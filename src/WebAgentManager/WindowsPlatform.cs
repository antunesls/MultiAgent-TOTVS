using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace WebAgentManager;

public record BrowserEntry(string Name, string Path);
public record ManagedAgentProcess(string Executable, DateTimeOffset StartedAt, IRunningProcess Process);
public interface IRunningProcess : IDisposable
{
    int Id { get; }
    bool HasExited { get; }
    int? ExitCode { get; }
    void Terminate();
}
public interface IPlatform
{
    string DefaultAgentDirectory { get; }
    Task<FileInspection> Inspect(string path);
    bool HasAnyAgent();
    IRunningProcess Start(ProcessStartInfo info);
    IReadOnlyList<BrowserEntry> Browsers();
    IReadOnlyList<ManagedAgentProcess> ManagedAgents(string instancesRoot);
}

public sealed class WindowsPlatform : IPlatform
{
    public string DefaultAgentDirectory => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "web-agent");

    public async Task<FileInspection> Inspect(string path)
    {
        if (!OperatingSystem.IsWindows()) throw new ArgumentException("Este aplicativo requer Windows.");
        await using var stream = File.OpenRead(path);
        var sha = Convert.ToHexString(await SHA256.HashDataAsync(stream));
        var version = "Não identificada";
        var architecture = "Instalador";
        if (path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
        {
            var metadata = FileVersionInfo.GetVersionInfo(path);
            version = metadata.ProductVersion ?? metadata.FileVersion ?? version;
            stream.Position = 0;
            using var reader = new BinaryReader(stream, Encoding.UTF8, true);
            if (stream.Length >= 64 && reader.ReadUInt16() == 0x5A4D)
            {
                stream.Position = 0x3c;
                var offset = reader.ReadInt32();
                if (offset >= 0 && offset <= stream.Length - 6)
                {
                    stream.Position = offset;
                    if (reader.ReadUInt32() == 0x4550)
                        architecture = reader.ReadUInt16() switch { 0x8664 => "x64", 0x014c => "x86", 0xaa64 => "ARM64", _ => "Desconhecida" };
                }
            }
        }
        // Caminho é argumento literal escapado, nunca um comando vindo do navegador.
        var literal = path.Replace("'", "''");
        var script = $"$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath '{literal}'; @{{status=[string]$s.Status; signer=[string]$s.SignerCertificate.Subject}} | ConvertTo-Json -Compress";
        var info = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe"))
        { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true };
        // O gerenciador pode ter sido iniciado pelo PowerShell 7. Seus caminhos
        // de módulos são incompatíveis com o Windows PowerShell 5.1 usado aqui
        // e impedem o carregamento de Microsoft.PowerShell.Security.
        // Sem a variável herdada, o filho calcula seus próprios caminhos padrão.
        info.Environment.Remove("PSModulePath");
        foreach (var argument in new[] { "-NoProfile", "-NonInteractive", "-EncodedCommand", Convert.ToBase64String(Encoding.Unicode.GetBytes(script)) }) info.ArgumentList.Add(argument);
        using var process = Process.Start(info) ?? throw new ArgumentException("Não foi possível verificar a assinatura digital.");
        var outputTask = process.StandardOutput.ReadToEndAsync();
        var errorTask = process.StandardError.ReadToEndAsync();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        try { await process.WaitForExitAsync(timeout.Token); }
        catch (OperationCanceledException)
        {
            process.Kill();
            throw new ArgumentException("A verificação de assinatura excedeu 60 segundos. Confira acesso à rede e certificados do Windows.");
        }
        var output = await outputTask;
        await errorTask;
        if (process.ExitCode != 0) throw new ArgumentException("O Windows não conseguiu verificar a assinatura digital do arquivo.");
        using var document = JsonDocument.Parse(output);
        var status = document.RootElement.GetProperty("status").GetString() ?? "Unknown";
        var signer = document.RootElement.GetProperty("signer").GetString() ?? "";
        var trusted = status == "Valid" && Rules.TotvsSigner(signer);
        // O recurso PE de alguns WebAgents informa apenas "1, 0, 0, 1".
        // O pacote instalado contém a versão do produto, sem executar o agente
        // (--version pode abrir console própria e aguardar uma tecla).
        if (trusted && Path.GetFileName(path).Equals("web-agent.exe", StringComparison.OrdinalIgnoreCase))
            version = AgentVersion.Resolve(path, version);
        return new(version.Trim(), architecture, sha, trusted, signer, status);
    }

    public bool HasAnyAgent()
    {
        var processes = Process.GetProcessesByName("web-agent");
        try { return processes.Length > 0; }
        finally { foreach (var process in processes) process.Dispose(); }
    }

    public IRunningProcess Start(ProcessStartInfo info) => new RunningProcess(Process.Start(info) ?? throw new ArgumentException("O Windows não iniciou o programa."));

    public IReadOnlyList<ManagedAgentProcess> ManagedAgents(string instancesRoot)
    {
        var found = new List<ManagedAgentProcess>();
        var prefix = Path.GetFullPath(instancesRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        using var current = Process.GetCurrentProcess();
        foreach (var process in Process.GetProcessesByName("web-agent"))
        {
            var retained = false;
            try
            {
                if (process.SessionId != current.SessionId) continue;
                // Mantém o handle da instância original, inclusive se o PID for reutilizado.
                _ = process.SafeHandle;
                var executable = process.MainModule?.FileName;
                if (executable is null || !Path.GetFullPath(executable).StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                SafeFiles.NoLinks(executable);
                var startedAt = new DateTimeOffset(process.StartTime.ToUniversalTime());
                if (process.HasExited) continue;
                found.Add(new(executable, startedAt, new RunningProcess(process)));
                retained = true;
            }
            catch (Exception error) when (error is InvalidOperationException or System.ComponentModel.Win32Exception or ArgumentException or IOException or UnauthorizedAccessException)
            { /* Processos inacessíveis ou que já encerraram não são controlados. */ }
            finally { if (!retained) process.Dispose(); }
        }
        return found;
    }

    public IReadOnlyList<BrowserEntry> Browsers()
    {
        var candidates = new[] { ("Microsoft Edge", @"Microsoft\Edge\Application\msedge.exe"), ("Google Chrome", @"Google\Chrome\Application\chrome.exe"), ("Mozilla Firefox", @"Mozilla Firefox\firefox.exe"), ("Brave", @"BraveSoftware\Brave-Browser\Application\brave.exe") };
        var roots = new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        return candidates.SelectMany(candidate => roots.Select(root => new BrowserEntry(candidate.Item1, Path.Combine(root, candidate.Item2)))).Where(browser => File.Exists(browser.Path)).DistinctBy(browser => browser.Path, StringComparer.OrdinalIgnoreCase).ToList();
    }

    private sealed class RunningProcess(Process initialProcess) : IRunningProcess
    {
        private readonly object gate = new();
        private Process? process = initialProcess;
        private bool exited;
        private int? exitCode;
        public int Id { get; } = initialProcess.Id;
        private void Refresh()
        {
            if (process is null) return;
            exited = process.HasExited;
            if (exited)
            {
                exitCode = process.ExitCode;
                process.Dispose();
                process = null;
            }
        }
        public bool HasExited { get { lock (gate) { Refresh(); return exited; } } }
        public int? ExitCode { get { lock (gate) { Refresh(); return exitCode; } } }
        public void Terminate()
        {
            lock (gate)
            {
                Refresh();
                if (process is null) return;
                try { process.Kill(entireProcessTree: false); }
                catch (InvalidOperationException)
                {
                    Refresh();
                    if (exited) return;
                    throw new IOException("O processo não pôde ser encerrado. Atualize a lista de sessões.");
                }
                if (!process.WaitForExit(5000)) throw new IOException("O WebAgent ainda não confirmou o encerramento. Atualize a lista antes de tentar novamente.");
                Refresh();
            }
        }
        public void Dispose()
        {
            lock (gate)
            {
                Refresh();
                process?.Dispose();
                process = null;
            }
        }
    }
}
