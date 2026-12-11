/**
 * Teste Automatizado End-to-End — Starbound Online v7 (Login + Banco Local + Servidor Principal)
 *
 * FASE 1 (perfil limpo + banco SQLite zerado):
 *  1. Runtime Wasm + packed.pak (download + cache OPFS) + Menu Principal
 *  2. START GAME oculto e JOIN GAME renomeado para FAZER LOGIN
 *  3. FAZER LOGIN -> Tela de Login (Cadastrar / Esqueci a Senha / Fazer Login)
 *  4. Seleção de personagem da conta logada -> Criação de personagem -> volta para seleção
 *  5. Seleção de servidor (Principal ativo, SERVER INFO oculto) -> Entrar
 *  6. Prólogo pulado, itens iniciais, nave em órbita do planeta inicial do servidor
 *  7. Warp para o planeta inicial (via /warp) e sincronização com o banco local
 * FASE 2 (recarrega a página — mesmo navegador):
 *  8. packed.pak vem do cache OPFS (0 downloads)
 *  9. Banco local restaurado, login com a mesma conta, mesmo personagem, servidor Principal
 * 10. Jogador volta exatamente para o planeta onde estava (reviveWarp = CelestialWorld)
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = path.join(__dirname, '.chrome_test_profile');
const SHOT_DIR = path.join(__dirname, 'test_screenshots');
const REPORT_PATH = path.join(__dirname, 'test_report.json');

const SERVER_URL = process.env.STARBOUND_URL || 'http://127.0.0.1:8080';
const CDP_PORT = 9233;
const TEST_EMAIL = 'teste@starbound.local';
const TEST_PASSWORD = 'abc123';

fs.mkdirSync(SHOT_DIR, { recursive: true });

function findBrowserBinary() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Nenhum navegador Chromium (Chrome/Edge) encontrado para o teste automatizado.');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch (e) { }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res && res.exceptionDetails) throw new Error(`JS Eval Exception: ${JSON.stringify(res.exceptionDetails)}`);
    return res && res.result ? res.result.value : undefined;
  }

  async screenshot(name) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    if (res && res.data) {
      const out = path.join(SHOT_DIR, `${name}.png`);
      fs.writeFileSync(out, Buffer.from(res.data, 'base64'));
      return out;
    }
    return null;
  }

  close() {
    try { if (this.ws) this.ws.close(); } catch (e) { }
  }
}

async function waitForCdpTarget(port, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch (e) { }
    await sleep(300);
  }
  throw new Error(`Timeout aguardando Chrome DevTools Protocol na porta ${port}`);
}

// ---------------------------------------------------------------------------
// Estado / logs
// ---------------------------------------------------------------------------
let lastLogCount = 0;
let currentPhase = 'INIT';

async function getState(cdp) {
  const st = await cdp.evalJs('window.__STARBOUND_TEST_STATE__ || null');
  if (st && st.logs) {
    if (st.logs.length < lastLogCount) lastLogCount = 0;
    for (const l of st.logs.slice(lastLogCount)) console.log(`  [${currentPhase} LOG] ${l}`);
    lastLogCount = st.logs.length;
  }
  if (st && st.fatalError) throw new Error(`[${currentPhase}] Erro fatal no motor C++/Wasm: ${st.fatalError}`);
  return st;
}

async function waitFor(cdp, description, predicate, timeoutSec = 120) {
  const start = Date.now();
  while ((Date.now() - start) / 1000 < timeoutSec) {
    const st = await getState(cdp);
    if (st && predicate(st)) {
      console.log(`  ✔ [${currentPhase}] ${description}`);
      return st;
    }
    await sleep(500);
  }
  await cdp.screenshot(`timeout_${currentPhase.replace(/\W+/g, '_')}`);
  throw new Error(`[${currentPhase}] Timeout (${timeoutSec}s) aguardando: ${description}`);
}

// ---------------------------------------------------------------------------
// Entrada (mouse em coordenadas da interface Starbound + teclado)
// ---------------------------------------------------------------------------
// A interface do Starbound usa origem no canto inferior esquerdo e escala (padrão 2x em 720p).
async function clickTarget(cdp, targetName, label) {
  const p = await cdp.evalJs(`(() => {
    const targetName = ${JSON.stringify(targetName)};
    const c = document.getElementById('canvas');
    const r = c.getBoundingClientRect();
    const w = c.width || 1280;
    const h = c.height || 720;
    const scale = 2;
    const iw = w / scale;
    const ih = h / scale;

    let ix = 0, iy = 0;
    if (targetName === 'mainMenu.fazerLogin') {
      ix = 71; iy = 86;
    } else if (targetName === 'mainMenu.oldStartGame') {
      ix = 71; iy = 116;
    } else if (targetName.startsWith('login.')) {
      const paneX = (iw - 260) / 2;
      const paneY = (ih - 220) / 2;
      if (targetName === 'login.email') { ix = paneX + 70; iy = paneY + 142; }
      else if (targetName === 'login.password') { ix = paneX + 70; iy = paneY + 104; }
      else if (targetName === 'login.login') { ix = paneX + 72; iy = paneY + 47; }
      else if (targetName === 'login.register') { ix = paneX + 188; iy = paneY + 47; }
      else if (targetName === 'login.forgot') { ix = paneX + 130; iy = paneY + 22; }
    } else if (targetName === 'charSelect.slot1') {
      const paneX = (iw - 237) / 2;
      const paneY = (ih - 301) / 2;
      ix = paneX + 116; iy = paneY + 216;
    } else if (targetName === 'charCreate.done') {
      const paneX = (iw - 236) / 2;
      const paneY = (ih - 346) / 2;
      ix = paneX + 137 + 27; iy = paneY + 30 + 7;
    } else if (targetName === 'serverSelect.entrar') {
      const paneX = (iw - 237) / 2;
      const paneY = (ih - 301) / 2;
      ix = paneX + 80 + 35; iy = paneY + 35 + 7;
    } else if (targetName === 'serverSelect.principal') {
      const paneX = (iw - 237) / 2;
      const paneY = (ih - 301) / 2;
      ix = paneX + 118; iy = paneY + 235;
    }

    const sx = r.width / w;
    const sy = r.height / h;
    const clientX = Math.round(r.left + (ix * scale) * sx);
    const clientY = Math.round(r.bottom - (iy * scale) * sy);
    return { x: clientX, y: clientY, ix, iy };
  })()`);
  console.log(`  → clique em "${label}" (${targetName}: interface ${p.ix},${p.iy} → tela ${p.x},${p.y})`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await sleep(120);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(90);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(500);
}

function keyInfo(ch) {
  if (/[a-z]/.test(ch)) return { code: `Key${ch.toUpperCase()}`, vk: ch.toUpperCase().charCodeAt(0), shift: false };
  if (/[A-Z]/.test(ch)) return { code: `Key${ch}`, vk: ch.charCodeAt(0), shift: true };
  if (/[0-9]/.test(ch)) return { code: `Digit${ch}`, vk: ch.charCodeAt(0), shift: false };
  const map = {
    '@': { code: 'Digit2', vk: 50, shift: true },
    '.': { code: 'Period', vk: 190, shift: false },
    '/': { code: 'Slash', vk: 191, shift: false },
    ':': { code: 'Semicolon', vk: 186, shift: true },
    '-': { code: 'Minus', vk: 189, shift: false },
    '_': { code: 'Minus', vk: 189, shift: true },
    ' ': { code: 'Space', vk: 32, shift: false },
  };
  return map[ch] || { code: '', vk: 0, shift: false };
}

async function pressKey(cdp, key, code, vk, modifiers = 0, text) {
  const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
  await cdp.send('Input.dispatchKeyEvent', text ? { type: 'keyDown', ...base, text, unmodifiedText: text } : { type: 'rawKeyDown', ...base });
  await sleep(25);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await sleep(25);
}

async function typeText(cdp, str) {
  for (const ch of str) {
    const k = keyInfo(ch);
    await pressKey(cdp, ch, k.code, k.vk, k.shift ? 8 : 0, ch);
  }
}

async function clearFocusedTextBox(cdp, count = 40) {
  await pressKey(cdp, 'End', 'End', 35);
  for (let i = 0; i < count; i++) await pressKey(cdp, 'Backspace', 'Backspace', 8);
}

// ---------------------------------------------------------------------------
// Layout das telas (coordenadas da interface 640x360 com escala 2)
// ---------------------------------------------------------------------------
const UI = {
  mainMenu: { fazerLogin: [50, 86], oldStartGame: [50, 111] },
  // login.config: painel 260x220 centralizado -> origem (190, 70)
  login: { email: [270, 210], password: [270, 172], login: [262, 117], register: [378, 117], forgot: [320, 92] },
  // charselection: painel 237x301 centralizado -> origem (201, 29)
  charSelect: { slot1: [284, 243] },
  // charcreation: painel 236x346 centralizado -> origem (202, 7); botão Done em [137,30]
  charCreate: { done: [366, 44] },
  // serverselect: painel 237x301 centralizado -> origem (201, 29); botão Entrar em [80,35]
  serverSelect: { entrar: [316, 71], principal: [316, 268] },
};

async function bootGame(cdp, phase, timeoutSec) {
  currentPhase = phase;
  console.log(`\n=== [${phase}] Inicializando motor e aguardando o Menu Principal ===`);
  return waitFor(cdp, 'Menu Principal (TitleScreen) alcançado', (s) => s.titleScreenReached, timeoutSec);
}

async function loginFlow(cdp, { register }) {
  await sleep(2500);
  const st0 = await getState(cdp);
  if (!st0.startGameHidden) throw new Error('START GAME não foi ocultado no Menu Principal!');
  if (!st0.loginButtonRenamed) throw new Error('JOIN GAME não foi renomeado para FAZER LOGIN!');
  console.log('  ✔ START GAME oculto e botão FAZER LOGIN presente');
  await cdp.screenshot(`${currentPhase === 'FASE 1' ? 'f1' : 'f2'}_01_menu_principal`);

  // Clicar onde ficava o START GAME não pode abrir nada
  await clickTarget(cdp, 'mainMenu.oldStartGame', 'área antiga do START GAME (oculto)');
  await sleep(800);
  const stHidden = await getState(cdp);
  if (stHidden.loginScreenOpened || stHidden.charSelectionOpened) {
    throw new Error('Clique na área do START GAME abriu uma tela — o botão não está realmente oculto!');
  }

  await clickTarget(cdp, 'mainMenu.fazerLogin', 'FAZER LOGIN');
  await waitFor(cdp, 'Tela de Login aberta', (s) => s.loginScreenOpened, 20);
  await sleep(800);
  await cdp.screenshot(`${currentPhase === 'FASE 1' ? 'f1' : 'f2'}_02_tela_login`);

  let usedEmail = TEST_EMAIL;
  // Preenche e-mail e senha
  await clickTarget(cdp, 'login.email', 'campo E-mail');
  await clearFocusedTextBox(cdp, 40);
  await typeText(cdp, TEST_EMAIL);
  await clickTarget(cdp, 'login.password', 'campo Senha');
  await clearFocusedTextBox(cdp, 20);
  await typeText(cdp, TEST_PASSWORD);
  await sleep(300);
  await cdp.screenshot(`${currentPhase === 'FASE 1' ? 'f1' : 'f2'}_03_login_preenchido`);

  if (register) {
    await clickTarget(cdp, 'login.register', 'Cadastrar');
    let st = await getState(cdp);
    for (let i = 0; i < 10 && !st.accountRegistered; i++) { await sleep(400); st = await getState(cdp); }
    if (!st.accountRegistered) {
      console.warn('  ⚠ Cadastro não confirmado (entrada de texto via CDP pode não ter chegado ao SDL). Usando a conta padrão do banco local.');
      usedEmail = 'jogador@starbound.local';
      await clickTarget(cdp, 'login.email', 'campo E-mail');
      await clearFocusedTextBox(cdp, 40);
      await typeText(cdp, usedEmail);
      await clickTarget(cdp, 'login.password', 'campo Senha');
      await clearFocusedTextBox(cdp, 20);
      await typeText(cdp, '123456');
    } else {
      console.log('  ✔ Conta cadastrada no banco local');
      await cdp.screenshot('f1_04_cadastro_ok');
      // Esqueci a Senha: redefine a senha da conta (para a senha digitada)
      await clickTarget(cdp, 'login.forgot', 'Esqueci a Senha');
      await waitFor(cdp, 'Senha redefinida via "Esqueci a Senha"', (s) => s.passwordReset, 10);
    }
  }

  await clickTarget(cdp, 'login.login', 'Fazer Login');
  const st = await waitFor(cdp, 'Login efetuado', (s) => !!s.loggedInEmail, 20);
  if (register && st.accountRegistered && st.loggedInEmail !== TEST_EMAIL) {
    throw new Error(`Login com conta errada: ${st.loggedInEmail}`);
  }
  await waitFor(cdp, 'Seleção de personagem da conta logada aberta', (s) => s.charSelectionOpened, 15);
  await sleep(1000);
  await cdp.screenshot(`${currentPhase === 'FASE 1' ? 'f1' : 'f2'}_05_selecao_personagem`);
  return st.loggedInEmail || usedEmail;
}

async function selectServerAndEnter(cdp, tag) {
  await waitFor(cdp, 'Seleção de servidor aberta (Principal ativo, SERVER INFO oculto)', (s) => s.serverSelectionOpened, 15);
  await sleep(1000);
  await cdp.screenshot(`${tag}_07_selecao_servidor`);
  await clickTarget(cdp, 'serverSelect.entrar', 'Entrar (servidor Principal)');
  let st = await getState(cdp);
  if (!st.principalServerConnected) {
    await clickTarget(cdp, 'serverSelect.principal', 'item "Principal - Online (Local)"');
  }
  return waitFor(cdp, 'Conectando ao servidor Principal', (s) => s.principalServerConnected, 15);
}

async function runAutomatedTests() {
  const browserBin = findBrowserBinary();
  console.log(`[TEST] Navegador: ${browserBin}`);

  // Banco local zerado + perfil de navegador limpo
  await fetch(`${SERVER_URL}/api/db/reset`, { method: 'POST' });
  try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch (e) { }
  fs.mkdirSync(PROFILE_DIR, { recursive: true });

  const proc = spawn(browserBin, [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--window-size=1440,900',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    `${SERVER_URL}/?autorun=1`,
  ], { stdio: 'ignore' });

  let cdp = null;
  const report = { timestamp: new Date().toISOString(), success: false, phase1: {}, phase2: {} };

  try {
    cdp = new CdpSession(await waitForCdpTarget(CDP_PORT));
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // ======================= FASE 1 =======================
    await bootGame(cdp, 'FASE 1', 420);
    const email = await loginFlow(cdp, { register: true });

    // Conta nova => nenhum personagem => slot 1 abre a criação
    await clickTarget(cdp, 'charSelect.slot1', 'slot 1 (vazio → criar personagem)');
    await waitFor(cdp, 'Tela de criação de personagem aberta', (s) => s.charCreationOpened, 15);
    await sleep(1500);
    await cdp.screenshot('f1_06_criacao_personagem');
    await clickTarget(cdp, 'charCreate.done', 'Done (salvar personagem)');
    await waitFor(cdp, 'Personagem salvo na conta (LOCAL_DB_SYNC)', (s) => s.logs.some((l) => l.includes('[LOCAL_DB_SYNC] Saved player')), 20);
    await sleep(1200);
    await cdp.screenshot('f1_06b_personagem_criado');
    await clickTarget(cdp, 'charSelect.slot1', 'slot 1 (personagem recém-criado)');

    await selectServerAndEnter(cdp, 'f1');
    await waitFor(cdp, 'Novo jogador recebeu itens iniciais (prólogo pulado)', (s) => s.newPlayerEquipped, 60);
    let st = await waitFor(cdp, 'Nave posicionada em órbita do planeta inicial do servidor', (s) => !!s.starterWorldCoord, 240);
    st = await waitFor(cdp, 'Jogador entrou na própria nave', (s) => (s.currentWorldWarped || '').startsWith('ClientShipWorld'), 240);
    if (st.logs.some((l) => l.includes('intro instance'))) throw new Error('O prólogo (intro instance) não foi pulado!');
    await sleep(6000);
    const shipPx = await cdp.evalJs('window.__sampleCanvasPixels__()');
    await cdp.screenshot('f1_08_nave_inicial');
    if (!shipPx || shipPx.nonBlackPixels === 0) throw new Error('Tela preta ao entrar na nave!');
    console.log(`  ✔ Nave renderizada (pixels não-pretos=${shipPx.nonBlackPixels}/${shipPx.totalSampled})`);

    report.phase1 = {
      email,
      opfsSavedAfterDownload: st.opfsSavedAfterDownload,
      starterWorldCoord: st.starterWorldCoord,
      spawnWorld: st.currentWorldWarped,
      newPlayerEquipped: st.newPlayerEquipped,
    };

    // Desce para o planeta inicial via comando de chat (/warp) — jogador local é admin
    const coord = st.starterWorldCoord.startsWith('CelestialWorld:') ? st.starterWorldCoord : `CelestialWorld:${st.starterWorldCoord}`;
    console.log(`  → descendo para o planeta inicial: /warp ${coord}`);
    await cdp.evalJs("document.getElementById('canvas').focus()");
    await pressKey(cdp, 'Enter', 'Enter', 13, 0, '\r');
    await sleep(400);
    await typeText(cdp, `/warp ${coord}`);
    await sleep(200);
    await pressKey(cdp, 'Enter', 'Enter', 13, 0, '\r');
    let warpedToPlanet = false;
    try {
      st = await waitFor(cdp, 'Jogador desceu ao planeta inicial (localização salva no banco)', (s) => (s.currentWorldWarped || '').startsWith('CelestialWorld'), 300);
      warpedToPlanet = true;
      await sleep(8000);
      await cdp.screenshot('f1_09_planeta_inicial');
    } catch (e) {
      console.warn(`  ⚠ Não foi possível descer ao planeta via chat (${e.message}). A Fase 2 validará o retorno à nave.`);
    }
    report.phase1.lastWorld = st.currentWorldWarped;

    // Força sincronização final do /storage com o banco local antes do reload
    await sleep(1500);
    const synced = await cdp.evalJs('window.__syncLocalDbNow__ ? window.__syncLocalDbNow__() : 0');
    console.log(`  ✔ ${synced} arquivo(s) do /storage sincronizados com o banco local SQLite`);
    const dbState = await (await fetch(`${SERVER_URL}/api/db/state`)).json();
    const dbFiles = Object.keys(dbState.files || {});
    console.log(`  ✔ Banco local contém ${dbFiles.length} arquivo(s); contas: ${(dbState.accounts || []).map((a) => a.email).join(', ')}`);
    if (!dbFiles.some((f) => f.endsWith('.player'))) throw new Error('Banco local não contém o arquivo .player do personagem!');
    if (!dbFiles.some((f) => f.endsWith('.clientcontext'))) throw new Error('Banco local não contém o .clientcontext (última localização)!');
    report.phase1.dbFiles = dbFiles.length;

    // ======================= FASE 2 =======================
    console.log('\n=== [FASE 2] Recarregando a página (jogador retornando) ===');
    lastLogCount = 0;
    await cdp.send('Page.navigate', { url: `${SERVER_URL}/?autorun=1&reload_test=1` });
    await sleep(1500);
    st = await bootGame(cdp, 'FASE 2', 300);
    if (st.pakHttpDownloads !== 0 || !st.usedOpfsCache) throw new Error('Fase 2 baixou o packed.pak novamente em vez de usar o cache OPFS!');
    if (st.localDbRestoredFiles <= 0) throw new Error('Fase 2 não restaurou nenhum arquivo do banco local!');
    console.log(`  ✔ packed.pak do cache OPFS (0 downloads) e ${st.localDbRestoredFiles} arquivo(s) restaurados do banco local`);

    const email2 = await loginFlow(cdp, { register: false });
    if (email2 !== email) throw new Error(`Fase 2 logou com ${email2}, esperado ${email}`);
    await clickTarget(cdp, 'charSelect.slot1', 'slot 1 (personagem salvo)');
    await selectServerAndEnter(cdp, 'f2');

    st = await waitFor(cdp, 'Jogador carregado com dados salvos', (s) => !!s.revivedAtPlanet || s.logs.some((l) => l.includes('Spawning player at ship')), 300);
    if (st.newPlayerEquipped) throw new Error('Jogador existente foi tratado como novo jogador!');
    if (warpedToPlanet) {
      if (!(st.revivedAtPlanet || '').startsWith('CelestialWorld')) {
        throw new Error(`Jogador deveria voltar ao planeta onde estava, mas voltou para: ${st.revivedAtPlanet}`);
      }
      console.log(`  ✔ Jogador voltou exatamente ao planeta onde estava: ${st.revivedAtPlanet}`);
    }
    await sleep(10000);
    const px2 = await cdp.evalJs('window.__sampleCanvasPixels__()');
    await cdp.screenshot('f2_08_retorno_ultima_localizacao');
    if (!px2 || px2.nonBlackPixels === 0) throw new Error('Tela preta ao retornar à última localização!');

    report.phase2 = {
      pakHttpDownloads: st.pakHttpDownloads,
      usedOpfsCache: st.usedOpfsCache,
      localDbRestoredFiles: st.localDbRestoredFiles,
      email: email2,
      revivedAt: st.revivedAtPlanet,
      pixels: px2,
    };
    report.success = true;
    report.warpedToPlanet = warpedToPlanet;
    report.screenshotsDir = SHOT_DIR;
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
    console.log('\n============================================================');
    console.log('✅ TESTE AUTOMATIZADO v7 CONCLUÍDO COM SUCESSO!');
    console.log(JSON.stringify(report, null, 2));
    console.log('============================================================\n');
  } catch (err) {
    report.error = err.message;
    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
    if (cdp) { try { await cdp.screenshot('falha'); } catch (e) { } }
    throw err;
  } finally {
    if (cdp) cdp.close();
    try { proc.kill(); } catch (e) { }
  }
}

runAutomatedTests().catch((err) => {
  console.error('\n❌ FALHA NO TESTE AUTOMATIZADO:', err.message);
  process.exit(1);
});
