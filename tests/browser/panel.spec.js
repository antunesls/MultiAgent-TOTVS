const { test, expect } = require('@playwright/test');

test('painel local, navegação, formulários e assinatura inválida', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page).toHaveTitle('MultAgent TOTVS · WebAgents');
  await expect(page.getByRole('link', { name: 'MultAgent TOTVS, início' })).toBeVisible();
  await expect(page.getByText('Conectado localmente')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Seus ambientes' })).toBeVisible();
  await expect(page.getByText('Seu próximo cliente começa aqui')).toBeVisible();
  await page.screenshot({ path: 'test-results/painel-desktop.png', fullPage: true });

  await page.getByRole('button', { name: 'Novo ambiente' }).click();
  await expect(page.getByRole('dialog', { name: '' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Pasta instalada', exact: true }).click();
  await page.locator('#folder-form [name=name]').fill('Teste sem agente');
  await page.locator('#folder-form [name=path]').fill('C:\\pasta-inexistente-wam');
  await page.getByRole('button', { name: 'Importar pasta', exact: true }).click();
  await expect(page.locator('#folder-error')).toContainText(/não contém web-agent\.exe|Feche os WebAgents pela bandeja/);
  await page.getByRole('button', { name: 'Instalador EXE / MSI' }).click();
  await page.locator('#installer-form [name=name]').fill('Instalador inválido de teste');
  await page.locator('#installer-form [name=file]').setInputFiles({ name: 'unsigned.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('Arquivo de teste; não é executável.') });
  const uploadResponse = page.waitForResponse(response => response.url().includes('/api/preparations/upload') && response.request().method() === 'POST', { timeout: 65000 });
  await page.getByRole('button', { name: 'Verificar instalador' }).click();
  expect((await uploadResponse).status()).toBe(400);
  // O provedor Authenticode pode recusar o formato antes de devolver NotSigned.
  await expect(page.locator('#installer-error')).toContainText(/assinatura TOTVS válida exigida|O Windows não conseguiu verificar a assinatura digital do arquivo\./, { timeout: 65000 });
  const bootstrap = await (await page.request.get('/api/bootstrap')).json();
  const rejectedState = await (await page.request.get('/api/state', { headers: { 'X-WAM-Token': bootstrap.token } })).json();
  expect(rejectedState.preparations).toEqual([]);
  expect(rejectedState.agents).toEqual([]);
  await page.locator('#agent-dialog [aria-label=Fechar]').click();

  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Diagnóstico local' })).toBeVisible();
  await page.getByRole('button', { name: 'Salvar preferência' }).click();
  await expect(page.getByRole('status')).toContainText('Preferência de navegador salva');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar cadastros' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^ambientes-.*\.json$/);
  await page.getByRole('button', { name: 'Histórico', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Histórico de operações' })).toBeVisible();
  await page.getByRole('button', { name: /Sessões/ }).click();
  await expect(page.getByRole('heading', { name: 'Nenhuma sessão iniciada' })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /Ambientes/ }).click();
  await expect(page.getByRole('heading', { name: 'Seus ambientes' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/painel-mobile.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('formulário de ambiente e confirmação de produção (API simulada, sem executar programas)', async ({ page }) => {
  const agent = { id: 'agent-ui-test', name: 'Cliente Alfa — 1.1.1', version: '1.1.1', architecture: 'x64', directory: 'C:\\Agentes\\teste', sha256: 'teste' };
  const fixture = { environments: [], agents: [agent], sessions: [], preparations: [], history: [], settings: { browser: '' }, browsers: [], diagnostics: { user: 'Teste', defaultAgentDirectory: 'C:\\Agentes', simultaneousValidation: 'Teste visual simulado' } };
  let launched = false;
  await page.route('**/api/state', route => route.fulfill({ json: fixture }));
  await page.route('**/api/environments', async route => {
    const entry = route.request().postDataJSON();
    fixture.environments = [{ ...entry, id: 'ui-test' }];
    await route.fulfill({ json: fixture.environments[0] });
  });
  await page.route('**/api/environments/ui-test/launch', route => { launched = true; return route.fulfill({ json: {} }); });
  await page.goto('/');
  await expect(page.getByText('Conectado localmente')).toBeVisible();
  await page.getByRole('button', { name: 'Novo ambiente' }).click();
  await page.locator('#environment-form [name=client]').fill('Cliente Alfa');
  await page.locator('#environment-form [name=name]').fill('Produção');
  await page.locator('#environment-form [name=kind]').selectOption('Produção');
  await page.locator('#environment-form [name=url]').fill('https://cliente-alfa:8080/webapp/');
  await page.locator('#environment-form [name=notes]').fill('<img src=x onerror=alert(1)>');
  await page.getByRole('button', { name: 'Salvar ambiente' }).click();
  await expect(page.locator('.environment-name')).toHaveText('Produção');
  await expect(page.locator('.environment-notes')).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator('.environment-notes img')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/ambiente-preenchido.png', fullPage: true });
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  expect(launched).toBe(false);
  await page.locator('#confirm-dialog').getByRole('button', { name: 'Cancelar' }).click();
  expect(launched).toBe(false);
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await page.locator('#confirm-dialog').getByRole('button', { name: 'Abrir produção' }).click();
  await expect.poll(() => launched).toBe(true);
  await page.route('**/api/agents/agent-ui-test/refresh', route => {
    agent.version = '1.1.2';
    return route.fulfill({ json: agent });
  });
  await page.getByRole('button', { name: 'WebAgents', exact: true }).click();
  await page.getByRole('button', { name: 'Atualizar identificação' }).click();
  await expect(page.locator('.agent-card .badge').first()).toHaveText('1.1.2');
  await expect(page.getByRole('status')).toContainText('Arquivos e vínculos preservados');
});

for (const origin of ['Novo ambiente', 'Criar ambiente']) {
  test(`novo cadastro após edição não reutiliza identificador anterior (${origin})`, async ({ page }) => {
    const original = { id: '11111111111111111111111111111111', client: 'LOCAL', name: 'TOTVS12', kind: 'Desenvolvimento', url: 'http://localhost:4321/', agentId: 'agent-test', browser: '', notes: 'Original', favorite: true };
    const fixture = { environments: [{ ...original }], agents: [{ id: 'agent-test', name: 'CPQ Produção', version: '1.1.1', architecture: 'x64' }], sessions: [], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
    const submissions = [];
    await page.route('**/api/state', route => route.fulfill({ json: fixture }));
    await page.route('**/api/environments', async route => {
      const entry = route.request().postDataJSON();
      submissions.push(entry);
      const saved = { ...entry, id: entry.id || '22222222222222222222222222222222' };
      const index = fixture.environments.findIndex(item => item.id === saved.id);
      if (index === -1) fixture.environments.push(saved);
      else fixture.environments[index] = saved;
      await route.fulfill({ json: saved });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
    await page.locator('#environment-form [name=notes]').fill('Editado');
    await page.getByRole('button', { name: 'Salvar ambiente' }).click();
    await expect(page.locator('#environment-dialog')).not.toBeVisible();
    expect(submissions[0].id).toBe(original.id);
    await expect(page.locator('.environment-notes')).toHaveText('Editado');

    if (origin === 'Criar ambiente') await page.getByRole('button', { name: 'WebAgents', exact: true }).click();
    if (origin === 'Novo ambiente') await page.locator('#new-environment').click();
    else await page.getByRole('button', { name: origin, exact: true }).click();
    await expect(page.locator('#environment-title')).toHaveText('Novo ambiente');
    await expect(page.locator('#environment-form [name=id]')).toHaveValue('');
    await expect(page.locator('#environment-form [name=notes]')).toHaveValue('');
    await expect(page.locator('#environment-form [name=favorite]')).not.toBeChecked();
    await page.locator('#environment-form [name=client]').fill('LOCAL');
    await page.locator('#environment-form [name=name]').fill('Outro ambiente');
    await page.locator('#environment-form [name=url]').fill('http://localhost:5432/');
    await page.getByRole('button', { name: 'Salvar ambiente' }).click();
    await expect(page.locator('.environment-row')).toHaveCount(2);
    expect(submissions[1].id).toBe('');
    expect(fixture.environments[0]).toEqual({ ...original, expectedAgentVersion: '', maximizeWindow: false, webEnvironment: '', initialProgram: '', programArguments: [], notes: 'Editado' });
    await page.reload();
    await expect(page.locator('.environment-row')).toHaveCount(2);
    await expect(page.getByRole('heading', { name: 'TOTVS12', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Outro ambiente', exact: true })).toBeVisible();
  });
}

test('atualização automática preserva preferência não salva após perder foco', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Conectado localmente')).toBeVisible();
  await page.getByRole('button', { name: 'Configurações', exact: true }).click();
  const input = page.locator('#settings-form [name=browser]');
  await input.fill('C:\\PreferenciaNaoSalva\\chrome.exe');
  await page.getByRole('heading', { name: 'Configurações', exact: true }).click();
  await page.waitForResponse(response => response.url().endsWith('/api/state') && response.status() === 200, { timeout: 12000 });
  await expect(input).toHaveValue('C:\\PreferenciaNaoSalva\\chrome.exe');
});

for (const kind of ['Desenvolvimento', 'Produção']) {
  test(`avisa divergência de versão antes de abrir ${kind}`, async ({ page }) => {
    const entry = { id: 'version-test', client: 'LOCAL', name: 'TOTVS12', kind, url: 'http://localhost:4321/', agentId: 'new-agent', expectedAgentVersion: '1.1.1', browser: '', notes: '', favorite: false };
    const fixture = { environments: [entry], agents: [{ id: 'new-agent', name: 'Novo', version: '1.1.2', architecture: 'x64' }, { id: 'matching-agent', name: 'Compatível', version: 'v1.1.1 - x64', architecture: 'x64' }], sessions: [], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
    let launches = 0;
    await page.route('**/api/state', route => route.fulfill({ json: fixture }));
    await page.route('**/api/environments/version-test/launch', route => { launches++; return route.fulfill({ json: {} }); });
    await page.route('**/api/environments', async route => {
      Object.assign(entry, route.request().postDataJSON());
      await route.fulfill({ json: entry });
    });
    await page.goto('/');
    await expect(page.locator('.environment-row .version-warning')).toContainText('exige WebAgent 1.1.1');
    await expect(page.locator('.environment-row .version-warning')).toContainText('versão 1.1.2');
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    await expect(page.locator('#confirm-title')).toHaveText('Versão do WebAgent diferente');
    expect(launches).toBe(0);
    if (kind === 'Produção') {
      await expect(page.locator('#confirm-accept')).toHaveText('Abrir produção mesmo assim');
      await expect(page.locator('#confirm-message')).toContainText('ambiente de produção');
    }
    await page.screenshot({ path: `test-results/alerta-versao-${kind}.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/alerta-versao-mobile-${kind}.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('#confirm-dialog').getByRole('button', { name: 'Cancelar' }).click();
    expect(launches).toBe(0);
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    await page.locator('#confirm-accept').click();
    await expect.poll(() => launches).toBe(1);
    await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
    await expect(page.locator('#environment-form [name=expectedAgentVersion]')).toHaveValue('1.1.1');
    await expect(page.locator('#environment-version-warning')).toBeVisible();
    await page.locator('#environment-agent').selectOption('matching-agent');
    await expect(page.locator('#environment-version-warning')).toBeHidden();
    // A quarta parte zero representa a mesma versão do agente.
    await page.locator('#environment-form [name=expectedAgentVersion]').fill('1.1.1.0');
    await expect(page.locator('#environment-version-warning')).toBeHidden();
    await page.getByRole('button', { name: 'Salvar ambiente' }).click();
    await expect(page.locator('#environment-dialog')).toBeHidden();
    await expect(page.locator('.environment-row .version-warning')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('.environment-row')).toContainText('Exigida pelo AppServer: 1.1.1.0');
    await page.getByRole('button', { name: 'Abrir', exact: true }).click();
    if (kind === 'Produção') {
      await expect(page.locator('#confirm-title')).toHaveText('Abrir produção?');
      await page.locator('#confirm-accept').click();
    }
    await expect.poll(() => launches).toBe(2);
    // Um cadastro novo não herda a exigência do ambiente editado.
    await page.getByRole('button', { name: 'Novo ambiente' }).click();
    await expect(page.locator('#environment-form [name=expectedAgentVersion]')).toHaveValue('');
    await expect(page.locator('#environment-version-warning')).toBeHidden();
  });
}

 test('preferência de janela maximizada é salva, editada e limpa em novo cadastro', async ({ page }) => {
  const original = { id: 'maximize-test', client: 'LOCAL', name: 'TOTVS12', kind: 'Desenvolvimento', url: 'http://localhost:4321/?E=teste&A=um&A=dois', agentId: 'agent-test', browser: '', notes: '', favorite: false };
  const fixture = { environments: [original], agents: [{ id: 'agent-test', name: 'Agente', version: '1.1.1', architecture: 'x64' }], sessions: [], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
  await page.route('**/api/state', route => route.fulfill({ json: fixture }));
  await page.route('**/api/environments', async route => {
    const entry = route.request().postDataJSON();
    expect(typeof entry.maximizeWindow).toBe('boolean');
    Object.assign(original, entry);
    await route.fulfill({ json: original });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
  const maximize = page.getByRole('checkbox', { name: 'Abrir janela maximizada' });
  // Cadastros antigos, sem o campo, mantêm o comportamento anterior.
  await expect(maximize).not.toBeChecked();
  await maximize.check();
  await page.getByRole('button', { name: 'Salvar ambiente' }).click();
  await expect(page.locator('#environment-dialog')).toBeHidden();
  expect(original.maximizeWindow).toBe(true);
  expect(original.url).toBe('http://localhost:4321/?E=teste&A=um&A=dois');
  await page.reload();
  await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
  await expect(maximize).toBeChecked();
  await maximize.uncheck();
  await page.getByRole('button', { name: 'Salvar ambiente' }).click();
  await expect(page.locator('#environment-dialog')).toBeHidden();
  expect(original.maximizeWindow).toBe(false);
  await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
  await maximize.check();
  await page.locator('#environment-dialog [aria-label=Fechar]').click();
  await page.getByRole('button', { name: 'Novo ambiente' }).click();
  await expect(maximize).not.toBeChecked();
});

 test('campos E, P e vários A preservam texto, ordem, vazios e edição', async ({ page }) => {
  const entry = { id: 'parameters-test', client: 'LOCAL', name: 'TOTVS12', kind: 'Produção', url: 'http://localhost:4321/?x=valor', agentId: 'agent-test', browser: '', notes: '', favorite: false };
  const fixture = { environments: [entry], agents: [{ id: 'agent-test', name: 'Agente', version: '1.1.1', architecture: 'x64' }], sessions: [], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
  let launches = 0;
  await page.route('**/api/state', route => route.fulfill({ json: fixture }));
  await page.route('**/api/environments/parameters-test/launch', route => { launches++; return route.fulfill({ json: {} }); });
  await page.route('**/api/environments', async route => {
    const posted = route.request().postDataJSON();
    expect(posted.programArguments.every(value => typeof value === 'string')).toBe(true);
    expect(posted).not.toHaveProperty('programArgument');
    Object.assign(entry, posted);
    await route.fulfill({ json: entry });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
  await expect(page.locator('[name=webEnvironment]')).toHaveValue('');
  await expect(page.locator('[name=initialProgram]')).toHaveValue('');
  await expect(page.locator('[name=programArgument]')).toHaveCount(0);
  await page.locator('[name=webEnvironment]').fill('produção');
  await page.locator('[name=initialProgram]').fill('SIGAMDI');
  const add = page.getByRole('button', { name: 'Adicionar argumento (A)' });
  await add.click();
  await page.getByRole('textbox', { name: 'Argumento A 1', exact: true }).fill('00123');
  await add.click();
  await page.getByRole('textbox', { name: 'Argumento A 2', exact: true }).fill('remover');
  await add.click();
  await page.getByRole('textbox', { name: 'Argumento A 3', exact: true }).fill('ação & + #');
  await add.click(); // Um argumento vazio é intencional e precisa permanecer.
  await page.getByRole('button', { name: 'Remover argumento A 2', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Argumento A 2', exact: true })).toHaveValue('ação & + #');
  await expect(page.getByRole('textbox', { name: 'Argumento A 3', exact: true })).toHaveValue('');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.launch-parameters').scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/parametros-abertura-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Salvar ambiente' }).click();
  await expect(page.locator('#environment-dialog')).toBeHidden();
  expect(entry.webEnvironment).toBe('produção');
  expect(entry.initialProgram).toBe('SIGAMDI');
  expect(entry.programArguments).toEqual(['00123', 'ação & + #', '']);
  expect(entry.url).toBe('http://localhost:4321/?x=valor');
  await page.reload();
  await page.getByRole('button', { name: 'Abrir', exact: true }).click();
  await expect(page.locator('#confirm-message')).toContainText('Ambiente (E): produção');
  await expect(page.locator('#confirm-message')).toContainText('Programa (P): SIGAMDI');
  await expect(page.locator('#confirm-message')).toContainText('Argumento A 1: 00123');
  await expect(page.locator('#confirm-message')).toContainText('Argumento A 3: (vazio)');
  expect(launches).toBe(0);
  await page.locator('#confirm-dialog').getByRole('button', { name: 'Cancelar' }).click();
  await page.getByRole('button', { name: 'Editar TOTVS12', exact: true }).click();
  await expect(page.locator('[name=webEnvironment]')).toHaveValue('produção');
  await expect(page.locator('[name=initialProgram]')).toHaveValue('SIGAMDI');
  await expect(page.locator('[name=programArgument]')).toHaveCount(3);
  await expect(page.getByRole('textbox', { name: 'Argumento A 1', exact: true })).toHaveValue('00123');
  await page.locator('#environment-dialog [aria-label=Fechar]').click();
  await page.getByRole('button', { name: 'Novo ambiente' }).click();
  await expect(page.locator('[name=webEnvironment]')).toHaveValue('');
  await expect(page.locator('[name=initialProgram]')).toHaveValue('');
  await expect(page.locator('[name=programArgument]')).toHaveCount(0);
});

for (const originalName of ['TOTVS12', 'T'.repeat(120)]) {
  test(`duplica cadastro completo com ID novo e preserva original (${originalName.length} caracteres)`, async ({ page }) => {
    const original = { id: '11111111111111111111111111111111', client: 'LOCAL', name: originalName, kind: 'Produção', url: 'http://localhost:4321/?x=valor', agentId: 'agent-test', expectedAgentVersion: '1.1.1', browser: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', maximizeWindow: true, notes: 'Observações originais', favorite: true, webEnvironment: 'teste', initialProgram: 'SIGAMDI', programArguments: ['00123', '', 'ação & teste'] };
    const snapshot = structuredClone(original);
    const fixture = { environments: [original], agents: [{ id: 'agent-test', name: 'Agente', version: '1.1.1', architecture: 'x64' }], sessions: [], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
    const submissions = [];
    const duplicateId = '22222222222222222222222222222222';
    let launches = 0;
    await page.route('**/api/state', route => route.fulfill({ json: fixture }));
    await page.route('**/api/environments', async route => {
      const entry = route.request().postDataJSON();
      submissions.push(entry);
      expect(entry.id).toBe('');
      const saved = { ...entry, id: duplicateId };
      fixture.environments.push(saved);
      await route.fulfill({ json: saved });
    });
    await page.route('**/api/environments/*/launch', route => { launches++; return route.fulfill({ json: {} }); });
    await page.goto('/');
    // Duplicar após uma edição também precisa remover a ação de excluir.
    await page.getByRole('button', { name: 'Editar ' + originalName, exact: true }).click();
    await expect(page.locator('#delete-environment')).toBeVisible();
    await page.locator('#environment-dialog [aria-label=Fechar]').click();
    await page.getByRole('button', { name: 'Duplicar ' + originalName, exact: true }).click();
    await expect(page.locator('#environment-title')).toHaveText('Duplicar ambiente');
    await expect(page.locator('#environment-form [name=id]')).toHaveValue('');
    await expect(page.locator('#delete-environment')).toHaveCount(0);
    await page.locator('#environment-form [name=notes]').fill('Descartar');
    await page.locator('#environment-dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    expect(submissions).toHaveLength(0);
    expect(fixture.environments).toEqual([snapshot]);
    await page.getByRole('button', { name: 'Duplicar ' + originalName, exact: true }).click();
    const expectedName = originalName.slice(0, 112) + ' (cópia)';
    await expect(page.locator('#environment-form [name=name]')).toHaveValue(expectedName);
    for (const field of ['client', 'kind', 'url', 'agentId', 'expectedAgentVersion', 'browser', 'notes', 'webEnvironment', 'initialProgram']) {
      await expect(page.locator('#environment-form [name=' + field + ']')).toHaveValue(snapshot[field]);
    }
    await expect(page.locator('#environment-form [name=favorite]')).toBeChecked();
    await expect(page.locator('#environment-form [name=maximizeWindow]')).toBeChecked();
    await expect(page.locator('[name=programArgument]')).toHaveCount(3);
    await expect(page.locator('[name=programArgument]').nth(0)).toHaveValue('00123');
    await expect(page.locator('[name=programArgument]').nth(1)).toHaveValue('');
    await page.locator('[name=programArgument]').nth(0).fill('00999');
    await page.getByRole('button', { name: 'Salvar ambiente', exact: true }).click();
    await expect(page.locator('.environment-row')).toHaveCount(2);
    expect(submissions).toEqual([{ ...snapshot, id: '', name: expectedName, programArguments: ['00999', '', 'ação & teste'] }]);
    expect(fixture.environments[0]).toEqual(snapshot);
    expect(fixture.environments[1].id).toBe(duplicateId);
    await page.reload();
    await expect(page.locator('.environment-row')).toHaveCount(2);
    const copiedRow = page.locator('.environment-row').filter({ has: page.getByRole('heading', { name: expectedName, exact: true }) });
    await copiedRow.getByRole('button', { name: 'Abrir', exact: true }).click();
    await expect(page.locator('#confirm-title')).toHaveText('Abrir produção?');
    expect(launches).toBe(0);
    await page.locator('#confirm-dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (originalName.length < 120) await page.screenshot({ path: 'test-results/duplicar-cadastro-mobile.png', fullPage: true });
  });
}

 test('encerrar sessão exige confirmação, mantém outras sessões e mostra falha real', async ({ page }) => {
  const first = { id: 'session-first', environmentId: 'environment-test', name: 'LOCAL / TOTVS12', pid: 123, startedAt: new Date().toISOString(), running: true };
  const second = { id: 'session-second', environmentId: 'other-environment', name: 'OUTRO / Homologação', pid: 456, startedAt: new Date().toISOString(), running: true };
  const alreadyClosed = { id: 'session-closed', environmentId: 'old-environment', name: 'LOCAL / Finalizada', pid: 789, startedAt: new Date().toISOString(), running: false };
  const fixture = { environments: [], agents: [], sessions: [first, second, alreadyClosed], preparations: [], history: [], settings: {}, browsers: [], diagnostics: {} };
  const requests = [];
  let failStop = true;
  await page.route('**/api/state', route => route.fulfill({ json: fixture }));
  await page.route('**/api/sessions/*/stop', async route => {
    requests.push({ url: route.request().url(), body: route.request().postDataJSON() });
    if (failStop) return route.fulfill({ status: 400, json: { error: 'O processo não pôde ser encerrado. Atualize a lista.' } });
    first.running = false;
    await route.fulfill({ json: first });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Sessões/ }).click();
  await expect(page.getByRole('heading', { name: 'Sessões dos ambientes', exact: true })).toBeVisible();
  await expect(page.locator('#session-count')).toHaveText('2');
  await expect(page.getByRole('button', { name: 'Encerrar sessão LOCAL / Finalizada', exact: true })).toHaveCount(0);
  const stop = page.getByRole('button', { name: 'Encerrar sessão LOCAL / TOTVS12', exact: true });
  await stop.click();
  await expect(page.locator('#confirm-message')).toContainText('PID 123');
  await expect(page.locator('#confirm-message')).toContainText('Salve seu trabalho');
  await expect(page.locator('#confirm-message')).toContainText('logout');
  await page.locator('#confirm-dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
  expect(requests).toHaveLength(0);
  expect(first.running).toBe(true);
  await stop.click();
  await page.locator('#confirm-accept').click();
  await expect(page.locator('#notice')).toContainText('O processo não pôde ser encerrado');
  await expect(stop).toBeEnabled();
  expect(first.running).toBe(true);
  await expect(page.locator('#session-count')).toHaveText('2');
  failStop = false;
  await stop.click();
  await page.locator('#confirm-accept').click();
  await expect(page.locator('#notice')).toContainText('WebAgent da sessão LOCAL / TOTVS12 encerrado');
  expect(requests).toHaveLength(2);
  expect(requests.every(item => item.url.endsWith('/api/sessions/session-first/stop'))).toBe(true);
  expect(requests.every(item => item.body.consent === true)).toBe(true);
  await expect(page.locator('#session-count')).toHaveText('1');
  await expect(stop).toHaveCount(0);
  expect(second.running).toBe(true);
  await expect(page.getByRole('button', { name: 'Encerrar sessão OUTRO / Homologação', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/controle-sessoes-mobile.png', fullPage: true });
});
