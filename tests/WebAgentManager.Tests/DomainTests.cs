using WebAgentManager;
using Xunit;

namespace WebAgentManager.Tests;

public class DomainTests
{
    [Fact]
    public void ParametrosOpcionaisVaziosPreservamUrlAntiga()
    {
        const string url = "https://cliente/webapp/?E=antigo&P=SIGAFAT&A=001&A=&A=dois%26tres#tela";
        Assert.Equal(url, Rules.LaunchUrl(new() { Url = url }));
    }

    [Fact]
    public void ParametrosPreenchidosSubstituemSomenteChavesCorrespondentes()
    {
        var entry = new EnvironmentEntry
        {
            Url = "https://cliente/webapp/?%45=antigo&e=outro&P=antigo&A=velho&A=outro&x=um%2Bdois#tela",
            WebEnvironment = "produção & teste", InitialProgram = "U_TESTE", ProgramArguments = ["00123", "", "um&dois=3+#"], MaximizeWindow = true
        };
        Assert.Equal("https://cliente/webapp/?x=um%2Bdois&E=produ%C3%A7%C3%A3o%20%26%20teste&P=U_TESTE&A=00123&A=&A=um%26dois%3D3%2B%23&maximize=true#tela", Rules.LaunchUrl(entry));
    }

    [Fact]
    public void ProgramaOpcionalPreservaAmbienteEArgumentosDaUrl()
    {
        var entry = new EnvironmentEntry { Url = "http://cliente/?E=original&P=antigo&A=001&A=001", InitialProgram = "SIGAMDI" };
        Assert.Equal("http://cliente/?E=original&A=001&A=001&P=SIGAMDI", Rules.LaunchUrl(entry));
    }

    [Fact]
    public void RecusaParametrosInvalidosEUrlFinalMuitoLonga()
    {
        var entry = new EnvironmentEntry { Url = "http://cliente/" };
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { WebEnvironment = "teste\n" }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { InitialProgram = new string('x', 121) }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = ["teste\r"] }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = [null!] }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = null! }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = Enumerable.Repeat("x", 51).ToList() }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = [new string('x', 1025)] }));
        Assert.Throws<ArgumentException>(() => Rules.LaunchUrl(entry with { ProgramArguments = Enumerable.Repeat(new string('x', 1024), 4).ToList() }));
    }

    [Theory]
    [InlineData("http://localhost:4321/", "http://localhost:4321/?maximize=true")]
    [InlineData("http://localhost:4321/?E=teste&P=SIGAMDI&A=um&A=dois%26tres#tela", "http://localhost:4321/?E=teste&P=SIGAMDI&A=um&A=dois%26tres&maximize=true#tela")]
    [InlineData("http://localhost:4321/?maximize=false&E=teste&MAXIMIZE=0", "http://localhost:4321/?E=teste&maximize=true")]
    [InlineData("http://localhost:4321/?%6daximize=false#tela?x=1", "http://localhost:4321/?maximize=true#tela?x=1")]
    public void JanelaMaximizadaPreservaParametrosDoAmbiente(string url, string expected)
    {
        var info = Rules.LaunchInfo(@"C:\Agentes\web-agent.exe", url, "", maximizeWindow: true);
        Assert.Equal("launch", info.ArgumentList[0]);
        Assert.Equal(expected, info.ArgumentList[1]);
    }

    [Theory]
    [InlineData("http://localhost:4321/?E=teste&A=um&A=dois#tela")]
    [InlineData("http://localhost:4321/?maximize=true")]
    public void SemMaximizarPreservaUrlOriginal(string url) =>
        Assert.Equal(url, Rules.LaunchInfo(@"C:\Agentes\web-agent.exe", url, "", maximizeWindow: false).ArgumentList[1]);

    [Theory]
    [InlineData("")]
    [InlineData("1.1.1")]
    [InlineData("1.1.1.0")]
    public void AceitaVersaoExigidaOpcional(string version) => Rules.Environment(new EnvironmentEntry
    {
        Client = "LOCAL", Name = "Teste", Url = "http://localhost:4321/", AgentId = "agente", ExpectedAgentVersion = version
    });

    [Theory]
    [InlineData("1.1")]
    [InlineData("1.1.1\n")]
    [InlineData("v1.1.1")]
    [InlineData("<script>")]
    [InlineData("111111111111111111111111111111111.1.1")]
    public void RecusaVersaoExigidaInvalida(string version) => Assert.Throws<ArgumentException>(() => Rules.Environment(new EnvironmentEntry
    {
        Client = "LOCAL", Name = "Teste", Url = "http://localhost:4321/", AgentId = "agente", ExpectedAgentVersion = version
    }));

    [Theory]
    [InlineData("http://127.0.0.1:8080/webapp/")]
    [InlineData("https://cliente.exemplo/webapp/?E=teste&P=SIGAFAT")]
    public void AceitaUrlWebApp(string url) => Assert.Equal(url, Rules.WebUrl(url));

    [Theory]
    [InlineData("file:///C:/teste")]
    [InlineData("javascript:alert(1)")]
    [InlineData("http://usuario:senha@servidor/")]
    [InlineData("http://servidor:99999/")]
    [InlineData("http://servidor/\n--help")]
    public void RecusaUrlInsegura(string url) => Assert.Throws<ArgumentException>(() => Rules.WebUrl(url));

    [Fact]
    public void LaunchUsaArgumentosSeparadosSemShell()
    {
        var info = Rules.LaunchInfo(@"C:\Agentes\cliente A\web-agent.exe", "https://servidor:443/webapp/?E=a&P=b", @"C:\Program Files\Edge\msedge.exe");
        Assert.False(info.UseShellExecute);
        Assert.Equal("launch", info.ArgumentList[0]);
        Assert.Equal("https://servidor:443/webapp/?E=a&P=b", info.ArgumentList[1]);
        Assert.Equal(@"--browser=C:\Program Files\Edge\msedge.exe", info.ArgumentList[2]);
    }

    [Fact]
    public void NavegadorPadraoOmiteParametro()
    {
        Assert.Equal(2, Rules.LaunchInfo(@"C:\web-agent.exe", "http://localhost/", "").ArgumentList.Count);
    }

    [Fact]
    public void AmbienteExigeClienteNomeEAgente()
    {
        Assert.Throws<ArgumentException>(() => Rules.Environment(new EnvironmentEntry()));
    }

    [Theory]
    [InlineData("1.0.15", @"C:\Program Files\Edge\msedge.exe")]
    [InlineData("1.0.23", "")]
    [InlineData("Não identificada", "")]
    public void RecusaVersaoIncompativelComModoDeAbertura(string version, string browser) => Assert.Throws<ArgumentException>(() => Rules.LaunchSupported(version, browser));

    [Theory]
    [InlineData("1.0.24", "")]
    [InlineData("1.0.16", @"C:\Program Files\Edge\msedge.exe")]
    [InlineData("v1.1.1 - x64", "")]
    public void AceitaVersaoCompativel(string version, string browser) => Rules.LaunchSupported(version, browser);

    [Theory]
    [InlineData("CN=TOTVS S.A., O=TOTVS S.A., C=BR", true)]
    [InlineData("CN=TOTVS S.A., O=Outra empresa, C=BR", false)]
    [InlineData("CN=NOTTOTVS, O=NOTTOTVS, C=BR", false)]
    [InlineData("CN=TOTVS S.A.", false)]
    public void ConfereOrganizacaoDoCertificadoSemSubstring(string subject, bool expected) => Assert.Equal(expected, Rules.TotvsSigner(subject));
}
