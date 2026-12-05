using System.Diagnostics;
using WebAgentManager;
using Xunit;

namespace WebAgentManager.Tests;

public class WindowsPlatformTests
{
    [Fact]
    public void EncerramentoRealAfetaSomenteProcessoCriadoPeloTeste()
    {
        if (!OperatingSystem.IsWindows()) return;
        var platform = new WindowsPlatform();
        ProcessStartInfo Sleeper()
        {
            var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"))
            { UseShellExecute = false, CreateNoWindow = true };
            foreach (var value in new[] { "-NoProfile", "-NonInteractive", "-Command", "Start-Sleep -Seconds 30" }) start.ArgumentList.Add(value);
            start.Environment.Remove("PSModulePath");
            return start;
        }
        using var first = platform.Start(Sleeper());
        using var second = platform.Start(Sleeper());
        try
        {
            Assert.False(first.HasExited);
            Assert.False(second.HasExited);
            first.Terminate();
            Assert.True(first.HasExited);
            Assert.False(second.HasExited);
            first.Terminate();
        }
        finally { first.Terminate(); second.Terminate(); }
    }

    [Fact]
    public async Task VerificadorRealRetornaNotSignedParaAssemblyDeTeste()
    {
        if (!OperatingSystem.IsWindows()) return;

        // Exercita o Windows PowerShell real, inclusive quando o runner herda
        // PSModulePath do PowerShell 7. Um DLL válido sem assinatura deve ser
        // classificado como NotSigned, sem erro ao carregar o verificador.
        var inspection = await new WindowsPlatform().Inspect(typeof(WindowsPlatformTests).Assembly.Location);

        Assert.Equal("NotSigned", inspection.Status);
        Assert.False(inspection.Trusted);
        Assert.Equal("", inspection.Signer);
        Assert.NotEmpty(inspection.Sha256);
    }
}
