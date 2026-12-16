/**
 * SpaceBound Online — Painel Administrativo de Testes + Console Detector de Erros (Exclusivo para admin@teste.com)
 * - Ícone lateral direito abaixo do Teleporte para o Admin abrir/fechar o Console de Erros ao vivo.
 * - Controles: +10.000 Pixels, Procurado (Horda T-800 1★-5★, zerar horda, prisão), God Mode, Vida, Fome,
 *   Energia, Clima, Dia/Noite, Criar Exterminadores/Drones/Robôs/Monstros, Licença VR, Nave e Manipulador.
 */
(function () {
  'use strict';

  const ADMIN_EMAIL = 'admin@teste.com';

  const state = {
    open: false,
    consoleOpen: false,
    consoleFilter: 'all', // 'all' | 'error' | 'warn'
    isAdminUser: false,
    serverAdminEnabled: false,
    godMode: false,
    pureInvuln: false,
    superSpeed: false,
    cmdQueue: Promise.resolve(),
  };

  const wrap = document.createElement('div');
  wrap.id = 'sb-admin-root';
  wrap.innerHTML = `
    <button id="sb-admin-fab" type="button" title="Abrir Painel Admin de Testes (F9)">
      🛠 ADMIN
    </button>

    <button id="sb-admin-console-btn" type="button" title="Console & Detector de Erros (Admin)">
      &gt;_
      <span id="sb-console-err-badge">0</span>
    </button>

    <div id="sb-admin-console-panel" role="region" aria-label="Console Detector de Erros Admin">
      <div class="sb-acon-head">
        <span class="sb-acon-title">&gt;_ CONSOLE DE ERROS — ADMIN</span>
        <div class="sb-acon-tabs">
          <button class="sb-acon-btn err" data-cfilter="error" id="sba-cf-err">Erros (0)</button>
          <button class="sb-acon-btn" data-cfilter="warn" id="sba-cf-warn">Avisos (0)</button>
          <button class="sb-acon-btn active" data-cfilter="all" id="sba-cf-all">Todos</button>
          <button class="sb-acon-btn" id="sba-con-copy">Copiar</button>
          <button class="sb-acon-btn" id="sba-con-clear">Limpar</button>
          <button class="sb-acon-btn" id="sba-con-close">✕</button>
        </div>
      </div>
      <div id="sb-admin-console-body" class="sb-acon-body"></div>
    </div>

    <div id="sb-admin-modal" role="dialog" aria-label="Painel Administrativo SpaceBound">
      <div class="sb-admin-card">
        <div class="sb-admin-head">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <h2>🛠 MENU DE ADMIN — SPACEBOUND</h2>
            <span class="sb-admin-badge">admin@teste.com</span>
          </div>
          <button id="sb-admin-close" class="sb-adm-btn" style="padding:5px 10px">✕ Fechar (F9)</button>
        </div>

        <div id="sb-admin-stats" class="sb-admin-stats">
          <span>Pixels: <b id="sba-pixels">0</b></span>
          <span>Procurado: <b id="sba-stars">0★</b></span>
          <span>Horda: <b id="sba-horde">0/0</b></span>
          <span>Licença VR: <b id="sba-lic">NÃO</b></span>
          <span>Nave: <b id="sba-ship">Nível 0</b></span>
          <span>Mundo: <b id="sba-world">-</b></span>
        </div>

        <div class="sb-admin-body">
          <!-- 1. ECONOMIA, LICENÇA & NAVE -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">💰 Economia, Licença VR, Manipulador & Nave</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn gold" data-act="add10k">+10.000 Pixels</button>
              <button class="sb-adm-btn gold" data-act="add1k">+1.000 Pixels</button>
              <button class="sb-adm-btn red" data-act="zeroPixels">Zerar Pixels</button>
              <button class="sb-adm-btn purple" data-act="giveLicense">✓ Dar Licença VR + Manipulador</button>
              <button class="sb-adm-btn" data-act="removeLicense">✕ Remover Licença VR</button>
              <button class="sb-adm-btn cyan" data-act="giveShip">🚀 Dar Nave Pronta + Manipulador</button>
              <button class="sb-adm-btn green" data-act="clearShipFlags">🛡 Liberar Nave Apreendida</button>
              <button class="sb-adm-btn cyan" data-act="warpSpawn">🏠 Ir para SpawnPlanet</button>
              <button class="sb-adm-btn cyan" data-act="warpShip">🛸 Subir para Minha Nave</button>
            </div>
          </div>

          <!-- 2. POLÍCIA DA FEDERAÇÃO (HORDA T-800 POR TELEPORTE) -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">🤖 Polícia da Federação Galáctica (Horda T-800)</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn red" data-act="starsUp">★ +1 Nível Procurado</button>
              <button class="sb-adm-btn green" data-act="starsDown">☆ -1 Nível Procurado</button>
              <button class="sb-adm-btn red" data-act="starsMax">★★★★★ Horda Máxima (5★)</button>
              <button class="sb-adm-btn green" data-act="starsZero">✓ Limpar Horda / Zerar (0★)</button>
              <button class="sb-adm-btn purple" data-act="forceArrest">⛓ Simular Prisão & Apreensão</button>
            </div>
          </div>

          <!-- 3. GOD MODE, VIDA, FOME & ENERGIA -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">❤️ God Mode, Vida, Fome, Energia & Mobilidade</div>
            <div class="sb-admin-grid">
              <button id="sba-btn-god" class="sb-adm-btn gold" data-act="toggleGod">⚡ God Mode (/admin): OFF</button>
              <button id="sba-btn-invuln" class="sb-adm-btn cyan" data-act="toggleInvuln">🛡 Invencível Puro: OFF</button>
              <button class="sb-adm-btn green" data-act="fillAll">💚 Encher Tudo (100%)</button>
              <button class="sb-adm-btn green" data-act="hpFull">❤️ Vida 100%</button>
              <button class="sb-adm-btn red" data-act="hpLow">🩸 Vida 20% (Testar Dano)</button>
              <button class="sb-adm-btn green" data-act="foodFull">🍖 Fome 100%</button>
              <button class="sb-adm-btn red" data-act="foodLow">🍽 Fome 15% (Testar Fome)</button>
              <button class="sb-adm-btn cyan" data-act="energyFull">🔋 Energia 100%</button>
              <button class="sb-adm-btn purple" data-act="fullbright">💡 Luz Total (Fullbright)</button>
              <button id="sba-btn-speed" class="sb-adm-btn cyan" data-act="toggleSpeed">🏃 Super Velocidade: OFF</button>
              <button class="sb-adm-btn red" data-act="suicide">💀 Testar Morte / Respawn</button>
            </div>
          </div>

          <!-- 4. CLIMA & HORÁRIO -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">🌦 Clima & Horário do Planeta</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn cyan" data-weather="clear">☀ Céu Limpo</button>
              <button class="sb-adm-btn cyan" data-weather="rain">🌧 Chuva</button>
              <button class="sb-adm-btn purple" data-weather="storm">⛈ Tempestade</button>
              <button class="sb-adm-btn cyan" data-weather="snow">❄ Neve</button>
              <button class="sb-adm-btn cyan" data-weather="snowstorm">🌨 Nevasca</button>
              <button class="sb-adm-btn purple" data-weather="glowingrain">✨ Chuva Brilhante</button>
              <button class="sb-adm-btn red" data-weather="meteorshower">☄ Chuva de Meteoros</button>
              <button class="sb-adm-btn red" data-weather="acidrain">☣ Chuva Ácida</button>
              <button class="sb-adm-btn" data-weather="fog">🌫 Neblina</button>
              <button class="sb-adm-btn gold" data-weather="sandstorm">🏜 Tempestade de Areia</button>
              <button class="sb-adm-btn gold" data-act="timeHalfDay">🌗 Alternar Dia / Noite (+420s)</button>
            </div>
          </div>

          <!-- 5. CRIAR INIMIGOS (EXTERMINADORES T-800, DRONES & MONSTROS) -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">👾 Criar Inimigos (Teleporte ao Lado do Jogador)</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn red" data-spawn="federationsoldier">🤖 Exterminador T-800</button>
              <button class="sb-adm-btn purple" data-spawn="peacekeeperdrone">🛸 Drone Caçador (HK)</button>
              <button class="sb-adm-btn purple" data-spawn="heavydrone">🛸 Drone Pesado Sombrio</button>
              <button class="sb-adm-btn red" data-spawn="bobot">🦾 Robô Exterminador</button>
              <button class="sb-adm-btn gold" data-spawn="poptop">🦖 Poptop (Natureza)</button>
              <button class="sb-adm-btn green" data-spawn="gleap">🟢 Gleap (Natureza)</button>
              <button class="sb-adm-btn red" data-spawn="bandit">🏴‍☠️ Bandido Espacial</button>
              <button class="sb-adm-btn cyan" data-act="clearEnemies">🧹 Limpar Inimigos Próximos</button>
            </div>
          </div>

          <!-- 6. ITENS & COMANDO LIVRE -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">🎒 Kits de Teste & Comando Rápido</div>
            <div class="sb-admin-grid" style="margin-bottom:8px">
              <button class="sb-adm-btn cyan" data-act="kitCombat">🔫 Kit Combate + Combustível</button>
              <button class="sb-adm-btn gold" data-act="kitMining">⛏ Kit Mineração & Fabricação</button>
            </div>
            <div class="sb-admin-cmd-row">
              <input id="sba-custom-cmd" type="text" placeholder="Digite qualquer comando (/spawnitem, /setweather, /run ...)" />
              <button id="sba-run-custom" class="sb-adm-btn green" style="text-align:center">▶ Executar</button>
            </div>
          </div>
        </div>

        <div id="sb-admin-log" class="sb-admin-log">Painel Admin pronto — exclusivo para admin@teste.com.</div>
      </div>
    </div>
  `;
  document.body.appendChild(wrap);

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setStatus(msg, isErr = false) {
    const el = $('sb-admin-log');
    if (!el) return;
    el.style.color = isErr ? '#fca5a5' : '#86efac';
    el.textContent = `[Admin ${new Date().toLocaleTimeString('pt-BR')}] ${msg}`;
  }

  function callWasm(fn, types = [], args = []) {
    try {
      if (window.Module && typeof window.Module.ccall === 'function') {
        window.Module.ccall(fn, null, types, args);
        return true;
      }
    } catch {}
    return false;
  }

  function sendSlashCommand(cmd) {
    state.cmdQueue = state.cmdQueue.then(async () => {
      if (!window.Module || typeof window.Module.ccall !== 'function') {
        setStatus('Motor do jogo ainda não inicializado.', true);
        return;
      }
      const canvas = document.getElementById('canvas');
      if (canvas) canvas.focus();
      callWasm('starbound_mobile_key', ['string', 'number'], ['Return', 1]);
      await sleep(35);
      callWasm('starbound_mobile_key', ['string', 'number'], ['Return', 0]);
      await sleep(95);
      callWasm('starbound_mobile_text', ['string'], [cmd]);
      await sleep(75);
      callWasm('starbound_mobile_key', ['string', 'number'], ['Return', 1]);
      await sleep(35);
      callWasm('starbound_mobile_key', ['string', 'number'], ['Return', 0]);
      await sleep(140);
    });
    return state.cmdQueue;
  }

  function ensureServerAdmin() {
    if (!state.serverAdminEnabled) {
      state.serverAdminEnabled = true;
      state.godMode = true;
      updateToggleLabels();
      return sendSlashCommand('/admin');
    }
    return Promise.resolve();
  }

  function updateToggleLabels() {
    const bGod = $('sba-btn-god');
    if (bGod) {
      bGod.textContent = state.godMode ? '⚡ God Mode (/admin): ON' : '⚡ God Mode (/admin): OFF';
      bGod.classList.toggle('active', state.godMode);
    }
    const bInv = $('sba-btn-invuln');
    if (bInv) {
      bInv.textContent = state.pureInvuln ? '🛡 Invencível Puro: ON' : '🛡 Invencível Puro: OFF';
      bInv.classList.toggle('active', state.pureInvuln);
    }
    const bSpd = $('sba-btn-speed');
    if (bSpd) {
      bSpd.textContent = state.superSpeed ? '🏃 Super Velocidade: ON' : '🏃 Super Velocidade: OFF';
      bSpd.classList.toggle('active', state.superSpeed);
    }
  }

  // Posiciona o ícone de Console exatamente abaixo dos ícones laterais (próximo ao Teleporte)
  function positionConsoleButton() {
    const btn = $('sb-admin-console-btn');
    if (!btn) return;
    const layout = window.__STARBOUND_MOBILE__?.getState()?.layout;
    const scale = (layout && layout.interfaceScale > 0) ? layout.interfaceScale : (window.innerHeight >= 680 ? 2 : 1.5);
    const sidebarBottomPx = Math.round(164 * scale + 12);
    const clampedTop = Math.max(150, Math.min(window.innerHeight - 54, sidebarBottomPx));
    btn.style.top = `${clampedTop}px`;
  }

  function renderAdminConsole() {
    const bus = window.__SPACEBOUND_LOG_BUS__;
    const entries = bus ? bus.getEntries() : [];
    let errCount = 0;
    let warnCount = 0;
    for (const e of entries) {
      if (e.level === 'error') errCount++;
      else if (e.level === 'warn') warnCount++;
    }

    const badge = $('sb-console-err-badge');
    const cBtn = $('sb-admin-console-btn');
    if (badge && cBtn) {
      badge.textContent = errCount > 99 ? '99+' : String(errCount);
      badge.classList.toggle('visible', errCount > 0);
      cBtn.classList.toggle('has-errors', errCount > 0);
      cBtn.title = errCount > 0
        ? `Console Admin (${errCount} erro(s) detectado(s)) — Clique para abrir/fechar`
        : 'Console & Detector de Erros (Admin) — Clique para abrir/fechar';
    }

    const cfErr = $('sba-cf-err');
    const cfWarn = $('sba-cf-warn');
    if (cfErr) cfErr.textContent = `Erros (${errCount})`;
    if (cfWarn) cfWarn.textContent = `Avisos (${warnCount})`;

    if (!state.consoleOpen) return;
    const body = $('sb-admin-console-body');
    if (!body) return;

    const filtered = state.consoleFilter === 'all'
      ? entries
      : entries.filter((e) => e.level === state.consoleFilter);

    if (!filtered.length) {
      body.innerHTML = state.consoleFilter === 'error'
        ? '<div class="sb-acon-empty">✓ Nenhum erro detectado até o momento!</div>'
        : '<div class="sb-acon-empty">Nenhum registro neste filtro.</div>';
      return;
    }

    const slice = filtered.slice(-180);
    body.innerHTML = slice.map((e) => {
      const safe = e.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<div class="sb-acon-line ${e.level}">[${e.ts}] ${safe}</div>`;
    }).join('');
    body.scrollTop = body.scrollHeight;
  }

  function setConsoleOpen(val) {
    if (val && !state.isAdminUser) return;
    state.consoleOpen = Boolean(val);
    $('sb-admin-console-panel').classList.toggle('visible', state.consoleOpen);
    $('sb-admin-console-btn').classList.toggle('open', state.consoleOpen);
    if (state.consoleOpen) {
      renderAdminConsole();
    } else if (typeof window.__focusGameCanvas__ === 'function') {
      window.__focusGameCanvas__();
    }
  }

  function checkAdminAccess() {
    const email = String(window.__STARBOUND_TEST_STATE__?.loggedInEmail || '').trim().toLowerCase();
    const tele = window.__SPACEBOUND_POLICE__?.getState()?.telemetry || window.__SPACEBOUND_TELEMETRY__ || null;
    const allowed = (email === ADMIN_EMAIL);
    state.isAdminUser = allowed;

    const inGame = Boolean(tele && tele.uuid);
    const fab = $('sb-admin-fab');
    if (fab) fab.classList.toggle('visible', allowed && inGame);

    const conBtn = $('sb-admin-console-btn');
    if (conBtn) {
      conBtn.classList.toggle('visible', allowed && inGame);
      if (allowed && inGame) positionConsoleButton();
    }

    if (!allowed) {
      if (state.open) setOpen(false);
      if (state.consoleOpen) setConsoleOpen(false);
    }

    if (allowed && tele && state.open) {
      $('sba-pixels').textContent = String(tele.pixels ?? 0);
      $('sba-stars').textContent = `${tele.wantedStars || 0}★`;
      $('sba-horde').textContent = `${tele.hordeRemaining || 0}/${tele.hordeTotal || 0}`;
      $('sba-lic').textContent = tele.pilotLicense ? 'APROVADA ✓' : 'NÃO';
      $('sba-ship').textContent = tele.shipSeized
        ? 'APREENDIDA'
        : `Nível ${tele.shipLevel || 0}`;
      $('sba-world').textContent = String(tele.worldId || '-').replace('InstanceWorld:', '');
    }
  }

  function setOpen(val) {
    if (val && !state.isAdminUser) return;
    state.open = Boolean(val);
    $('sb-admin-modal').classList.toggle('visible', state.open);
    if (state.open) {
      checkAdminAccess();
      updateToggleLabels();
    } else if (typeof window.__focusGameCanvas__ === 'function') {
      window.__focusGameCanvas__();
    }
  }

  async function runAction(act) {
    if (!state.isAdminUser) return;
    switch (act) {
      case 'add10k':
        await sendSlashCommand('/run player.addCurrency("money", 10000)');
        setStatus('+10.000 Pixels adicionados à sua conta!');
        break;
      case 'add1k':
        await sendSlashCommand('/run player.addCurrency("money", 1000)');
        setStatus('+1.000 Pixels adicionados!');
        break;
      case 'zeroPixels':
        await sendSlashCommand('/run player.consumeCurrency("money", player.currency("money"))');
        setStatus('Pixels zerados.');
        break;
      case 'giveLicense':
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense", true); player.giveEssentialItem("beamaxe", "beamaxe")');
        setStatus('Licença de Piloto (VR) + Manipulador de Matéria concedidos!');
        break;
      case 'removeLicense':
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense", false)');
        setStatus('Licença de Piloto removida.');
        break;
      case 'giveShip':
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense",true); player.setProperty("spacebound_hasShip",true); player.setProperty("spacebound_shipSeized",false); player.giveEssentialItem("beamaxe","beamaxe"); player.upgradeShip({shipLevel=3,maxFuel=1000,crewSize=2,shipSpeed=15.0,capabilities={"teleport","planetTravel","systemTravel"}})');
        setStatus('Nave Nível 3 + Manipulador de Matéria equipados!');
        break;
      case 'clearShipFlags':
        await sendSlashCommand('/run player.setProperty("spacebound_shipSeized",false); player.setProperty("spacebound_shipDestroyed",false)');
        setStatus('Status de apreensão da nave limpo!');
        break;
      case 'warpSpawn':
        callWasm('starbound_warp_spawnplanet');
        setStatus('Teletransportando para SpawnPlanet...');
        setOpen(false);
        break;
      case 'warpShip':
        callWasm('starbound_warp_to_ship');
        setStatus('Subindo para sua nave...');
        setOpen(false);
        break;
      case 'starsUp':
        callWasm('starbound_police_add_crime', ['number'], [1]);
        setStatus('+1 estrela de procurado — horda T-800 teleportando!');
        break;
      case 'starsMax':
        callWasm('starbound_police_add_crime', ['number'], [5]);
        setStatus('Nível MÁXIMO (5★) — horda completa de Exterminadores iniciada!');
        break;
      case 'starsDown':
        await sendSlashCommand('/run local s=math.max(0,(player.getProperty("spacebound_wantedStars") or 0)-1); player.setProperty("spacebound_wantedStars",s); player.setProperty("spacebound_underPoliceAttack",s>0); status.setStatusProperty("spacebound_wantedStars",s)');
        setStatus('-1 estrela de procurado!');
        break;
      case 'starsZero':
        await sendSlashCommand('/run world.sendEntityMessage(player.id(),"spacebound_hordeCleared",false); status.setStatusProperty("spacebound_adminClear", os.time())');
        setStatus('Horda limpa e nível de procurado zerado (0★)!');
        break;
      case 'forceArrest':
        callWasm('starbound_police_on_arrest');
        setStatus('Prisão e apreensão pela Federação simuladas!');
        setOpen(false);
        break;
      case 'toggleGod':
        state.godMode = !state.godMode;
        state.serverAdminEnabled = state.godMode;
        updateToggleLabels();
        await sendSlashCommand('/admin');
        setStatus(state.godMode ? 'God Mode (/admin) ATIVADO!' : 'God Mode (/admin) DESATIVADO!');
        break;
      case 'toggleInvuln':
        state.pureInvuln = !state.pureInvuln;
        updateToggleLabels();
        if (state.pureInvuln) {
          await sendSlashCommand('/run status.setPersistentEffects("sb_admin_god",{{stat="invulnerable",amount=1},{stat="breathProtection",amount=1}})');
          setStatus('Invencibilidade pura ATIVADA!');
        } else {
          await sendSlashCommand('/run status.clearPersistentEffects("sb_admin_god")');
          setStatus('Invencibilidade pura DESATIVADA!');
        }
        break;
      case 'fillAll':
        await sendSlashCommand('/run status.setResourcePercentage("health",1); status.setResourcePercentage("food",1); status.setResourcePercentage("energy",1); status.setResourcePercentage("breath",1)');
        setStatus('Vida, Fome, Energia e Oxigênio restaurados para 100%!');
        break;
      case 'hpFull':
        await sendSlashCommand('/run status.setResourcePercentage("health", 1.0)');
        setStatus('Vida restaurada para 100%!');
        break;
      case 'hpLow':
        await sendSlashCommand('/run status.setResourcePercentage("health", 0.2)');
        setStatus('Vida reduzida para 20% (teste de dano).');
        break;
      case 'foodFull':
        await sendSlashCommand('/run status.setResourcePercentage("food", 1.0)');
        setStatus('Fome restaurada para 100%!');
        break;
      case 'foodLow':
        await sendSlashCommand('/run status.setResourcePercentage("food", 0.15)');
        setStatus('Fome reduzida para 15% (teste de fome).');
        break;
      case 'energyFull':
        await sendSlashCommand('/run status.setResourcePercentage("energy", 1.0)');
        setStatus('Energia restaurada para 100%!');
        break;
      case 'fullbright':
        await ensureServerAdmin();
        await sendSlashCommand('/fullbright');
        setStatus('Fullbright (Luz Total) alternado!');
        break;
      case 'toggleSpeed':
        state.superSpeed = !state.superSpeed;
        updateToggleLabels();
        if (state.superSpeed) {
          await sendSlashCommand('/run status.setPersistentEffects("sb_admin_spd",{{stat="runSpeedMultiplier",effectiveMultiplier=1.75},{stat="jumpModifier",amount=0.55}})');
          setStatus('Super Velocidade + Super Pulo ATIVADOS!');
        } else {
          await sendSlashCommand('/run status.clearPersistentEffects("sb_admin_spd")');
          setStatus('Velocidade normal restaurada.');
        }
        break;
      case 'suicide':
        await sendSlashCommand('/suicide');
        setStatus('Teste de morte/respawn acionado.');
        setOpen(false);
        break;
      case 'timeHalfDay':
        await ensureServerAdmin();
        await sendSlashCommand('/timewarp 420');
        setStatus('Horário avançado em +420s (Dia <-> Noite)!');
        break;
      case 'clearEnemies':
        await sendSlashCommand(`/run status.setStatusProperty("spacebound_adminClear", ${Date.now()})`);
        setStatus('Inimigos próximos removidos no servidor!');
        break;
      case 'kitCombat':
        await sendSlashCommand('/run player.giveItem({name="commonassaultrifle",count=1}); player.giveItem({name="torch",count=20}); player.giveItem({name="bandage",count=15}); player.giveItem({name="liquidfuel",count=500})');
        setStatus('Kit Combate (Rifle + Tochas + Bandagens + 500 Erchius) entregue!');
        break;
      case 'kitMining':
        await sendSlashCommand('/run player.giveEssentialItem("beamaxe","beamaxe"); player.giveItem({name="coalore",count=20}); player.giveItem({name="copperore",count=20}); player.giveItem({name="ironore",count=20}); player.giveItem({name="silverore",count=20}); player.giveItem({name="torch",count=15})');
        setStatus('Kit Mineração (Manipulador + Minérios + Tochas) entregue!');
        break;
    }
  }

  async function setWeather(weatherId) {
    if (!state.isAdminUser) return;
    await ensureServerAdmin();
    await sendSlashCommand(`/setweather ${weatherId} force`);
    setStatus(`Clima alterado para "${weatherId}"!`);
  }

  async function spawnEnemy(kind) {
    if (!state.isAdminUser) return;
    const seq = Date.now();
    await sendSlashCommand(`/run status.setStatusProperty("spacebound_adminSpawn", { kind = "${kind}", seq = ${seq} })`);
    setStatus(`Teleporte server-side de "${kind}" enviado ao servidor!`);
  }

  $('sb-admin-fab').addEventListener('click', () => setOpen(!state.open));
  $('sb-admin-close').addEventListener('click', () => setOpen(false));
  $('sb-admin-modal').addEventListener('click', (e) => {
    if (e.target === $('sb-admin-modal')) setOpen(false);
  });

  $('sb-admin-console-btn').addEventListener('click', () => setConsoleOpen(!state.consoleOpen));
  $('sba-con-close').addEventListener('click', () => setConsoleOpen(false));
  $('sba-con-clear').addEventListener('click', () => {
    if (window.__SPACEBOUND_LOG_BUS__) window.__SPACEBOUND_LOG_BUS__.clear();
    renderAdminConsole();
  });
  $('sba-con-copy').addEventListener('click', () => {
    const bus = window.__SPACEBOUND_LOG_BUS__;
    const entries = bus ? bus.getEntries() : [];
    const txt = entries.map((e) => `[${e.ts}][${e.level.toUpperCase()}] ${e.text}`).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).catch(() => {});
    }
    const btn = $('sba-con-copy');
    if (btn) {
      const old = btn.textContent;
      btn.textContent = 'Copiado ✓';
      setTimeout(() => { btn.textContent = old; }, 1200);
    }
  });
  wrap.querySelectorAll('[data-cfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.consoleFilter = btn.dataset.cfilter || 'all';
      wrap.querySelectorAll('[data-cfilter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderAdminConsole();
    });
  });

  if (window.__SPACEBOUND_LOG_BUS__) {
    window.__SPACEBOUND_LOG_BUS__.subscribe(() => renderAdminConsole());
  }

  wrap.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', () => runAction(btn.dataset.act));
  });
  wrap.querySelectorAll('[data-weather]').forEach((btn) => {
    btn.addEventListener('click', () => setWeather(btn.dataset.weather));
  });
  wrap.querySelectorAll('[data-spawn]').forEach((btn) => {
    btn.addEventListener('click', () => spawnEnemy(btn.dataset.spawn));
  });

  const runCustom = async () => {
    const inp = $('sba-custom-cmd');
    const txt = (inp.value || '').trim();
    if (!txt) return;
    await ensureServerAdmin();
    await sendSlashCommand(txt.startsWith('/') ? txt : '/' + txt);
    setStatus(`Comando executado: ${txt}`);
    inp.value = '';
  };
  $('sba-run-custom').addEventListener('click', runCustom);
  $('sba-custom-cmd').addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') runCustom();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F9' && state.isAdminUser) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(!state.open);
    } else if (e.code === 'Escape' && (state.open || state.consoleOpen)) {
      e.preventDefault();
      e.stopPropagation();
      if (state.open) setOpen(false);
      if (state.consoleOpen) setConsoleOpen(false);
    }
  }, true);

  window.addEventListener('resize', positionConsoleButton);
  setInterval(checkAdminAccess, 500);
  renderAdminConsole();

  window.__SPACEBOUND_ADMIN__ = {
    refresh: checkAdminAccess,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggleConsole: () => setConsoleOpen(!state.consoleOpen),
    isAdmin: () => state.isAdminUser,
  };
})();
