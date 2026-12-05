using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using WebAgentManager;
using Xunit;

namespace WebAgentManager.Tests;

public sealed class ApiTests : IAsyncLifetime
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "wam-api-" + Guid.NewGuid().ToString("N"));
    private readonly WebApplicationFactory<Program> factory;
    private readonly HttpClient client;
    private readonly Store storeInstance;
    public ApiTests()
    {
        storeInstance = new Store(root);
        factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll<Store>();
            services.AddSingleton(storeInstance);
            services.RemoveAll<IPlatform>();
            services.AddSingleton<IPlatform>(new FakePlatform());
        }));
        client = factory.CreateClient(new() { BaseAddress = new Uri("http://127.0.0.1:17643") });
    }

    private async Task Authorize()
    {
        var response = await client.GetFromJsonAsync<JsonElement>("/api/bootstrap");
        client.DefaultRequestHeaders.Add("X-WAM-Token", response.GetProperty("token").GetString());
    }

    [Fact]
    public async Task IdentificaProjetoComoMultAgentTotvs()
    {
        var bootstrap = await client.GetFromJsonAsync<JsonElement>("/api/bootstrap");
        Assert.Equal("MultAgentTOTVS", bootstrap.GetProperty("product").GetString());
        Assert.Equal("MultAgent TOTVS", bootstrap.GetProperty("name").GetString());
        var html = await client.GetStringAsync("/");
        Assert.Contains("<title>MultAgent TOTVS · WebAgents</title>", html);
        Assert.DoesNotContain("Estação Protheus", html);
    }

    [Fact]
    public async Task BootstrapUsaVersaoDoExecutavelPublicado()
    {
        var bootstrap = await client.GetFromJsonAsync<JsonElement>("/api/bootstrap");
        Assert.Equal(typeof(Program).Assembly.GetName().Version!.ToString(3), bootstrap.GetProperty("version").GetString());
    }

    [Fact]
    public async Task ApiRecusaTokenAusente() => Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/state")).StatusCode);

    [Fact]
    public async Task EncerramentoRecusaTokenAusente() => Assert.Equal(HttpStatusCode.Forbidden,
        (await client.PostAsJsonAsync("/api/sessions/qualquer/stop", new { consent = true })).StatusCode);

    [Fact]
    public async Task ApiEncerraSomenteSessaoRegistradaComConsentimento()
    {
        await Authorize();
        var service = factory.Services.GetRequiredService<AgentService>();
        var source = Path.Combine(root, "source");
        Directory.CreateDirectory(source);
        File.WriteAllText(Path.Combine(source, "web-agent.exe"), "teste");
        var agent = await service.ImportFolder("Agente", source);
        var environment = storeInstance.SaveEnvironment(new() { Client = "LOCAL", Name = "Teste", Url = "http://cliente/", AgentId = agent.Id });
        var session = await service.Launch(environment.Id);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/sessions/ausente/stop", new { consent = true })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync($"/api/sessions/{session.Id}/stop", new { consent = false })).StatusCode);
        Assert.True(Assert.Single(service.Sessions()).Running);
        var response = await client.PostAsJsonAsync($"/api/sessions/{session.Id}/stop", new { consent = true });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.False((await response.Content.ReadFromJsonAsync<SessionEntry>())!.Running);
        Assert.False(Assert.Single(service.Sessions()).Running);
    }

    [Fact]
    public async Task BootstrapRecusaHostExterno()
    {
        client.DefaultRequestHeaders.Host = "attacker.example:17643";
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/bootstrap")).StatusCode);
    }

    [Fact]
    public async Task RecusaOriginExternoMesmoComToken()
    {
        await Authorize();
        client.DefaultRequestHeaders.Add("Origin", "https://attacker.example");
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/state")).StatusCode);
    }

    [Fact]
    public async Task BootstrapRecusaRequisicaoCrossSite()
    {
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "cross-site");
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/bootstrap")).StatusCode);
    }

    [Fact]
    public async Task EstadoAutenticadoECrudFuncionam()
    {
        await Authorize();
        var state = await client.GetAsync("/api/state");
        Assert.Equal(HttpStatusCode.OK, state.StatusCode);
        var store = factory.Services.GetRequiredService<Store>();
        store.AddAgent(new("teste", "Teste", "1.1.1", "x64", root, "hash"));
        var response = await client.PostAsJsonAsync("/api/environments", new EnvironmentEntry { Client = "Cliente", Name = "HML", Url = "http://cliente:8080/webapp/", AgentId = "teste" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var entry = (await response.Content.ReadFromJsonAsync<EnvironmentEntry>())!;
        Assert.NotEqual("", entry.Id);
        Assert.Equal(HttpStatusCode.OK, (await client.DeleteAsync("/api/environments/" + entry.Id)).StatusCode);
        Assert.Empty(store.Environments());
    }

    [Fact]
    public async Task RecusaAbrirAmbienteInexistente()
    {
        await Authorize();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/environments/ausente/launch", new { })).StatusCode);
    }

    [Fact]
    public async Task RecusaAtualizarAgenteInexistente()
    {
        await Authorize();
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/agents/ausente/refresh", new { })).StatusCode);
    }

    [Fact]
    public async Task RecusaCamposNullSemErroInterno()
    {
        await Authorize();
        var body = new StringContent("{\"client\":null,\"name\":\"Teste\",\"url\":\"http://cliente/\",\"agentId\":\"teste\"}", System.Text.Encoding.UTF8, "application/json");
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync("/api/environments", body)).StatusCode);
    }

    [Fact]
    public async Task PublicaPainelComCspESemRecursosRemotos()
    {
        var response = await client.GetAsync("/");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("default-src 'self'", string.Join("", response.Headers.GetValues("Content-Security-Policy")));
        Assert.Contains("Ambientes", await response.Content.ReadAsStringAsync());
    }

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        client.Dispose();
        await factory.DisposeAsync();
        storeInstance.Dispose();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        if (Directory.Exists(root)) Directory.Delete(root, true);
    }
}
