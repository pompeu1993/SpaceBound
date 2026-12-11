/**
 * SpaceBound Online — Painel Administrativo de Testes (Exclusivo para admin@teste.com)
 * Controles completos: +10.000 Pixels, Procurado (+/- estrelas, 5★, despistar, prisão),
 * God Mode, Invencibilidade, Vida, Fome, Energia, Clima, Dia/Noite, Criar Inimigos, Nave e Itens.
 */
(function () {
  'use strict';

  const ADMIN_EMAIL = 'admin@teste.com';

  const state = {
    open: false,
    isAdminUser: false,
    serverAdminEnabled: false,
    godMode: false,
    pureInvuln: false,
    superSpeed: false,
    cmdQueue: Promise.resolve(),
  };

  // Cria botão flutuante + modal do Painel de Admin
  const wrap = document.createElement('div');
  wrap.id = 'sb-admin-root';
  wrap.innerHTML = `
    <button id="sb-admin-fab" type="button" title="Abrir Painel Admin de Testes (F9)">
      🛠 ADMIN
    </button>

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
          <span>Licença VR: <b id="sba-lic">NÃO</b></span>
          <span>Nave: <b id="sba-ship">Nível 0</b></span>
          <span>Mundo: <b id="sba-world">-</b></span>
        </div>

        <div class="sb-admin-body">
          <!-- 1. ECONOMIA & NAVE -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">💰 Economia, Licença VR & Nave</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn gold" data-act="add10k">+10.000 Pixels</button>
              <button class="sb-adm-btn gold" data-act="add1k">+1.000 Pixels</button>
              <button class="sb-adm-btn red" data-act="zeroPixels">Zerar Pixels</button>
              <button class="sb-adm-btn purple" data-act="giveLicense">✓ Dar Licença Piloto VR</button>
              <button class="sb-adm-btn" data-act="removeLicense">✕ Remover Licença VR</button>
              <button class="sb-adm-btn cyan" data-act="giveShip">🚀 Dar Nave Pronta (Nv.3)</button>
              <button class="sb-adm-btn green" data-act="clearShipFlags">🛡 Limpar Destruição/Apreensão</button>
              <button class="sb-adm-btn cyan" data-act="warpSpawn">🏠 Ir para SpawnPlanet</button>
              <button class="sb-adm-btn cyan" data-act="warpShip">🛸 Subir para Minha Nave</button>
            </div>
          </div>

          <!-- 2. POLÍCIA DA FEDERAÇÃO (PROCURADO) -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">🚔 Polícia da Federação Galáctica (Procurado)</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn red" data-act="starsUp">★ +1 Nível Procurado</button>
              <button class="sb-adm-btn green" data-act="starsDown">☆ -1 Nível Procurado</button>
              <button class="sb-adm-btn red" data-act="starsMax">★★★★★ Procurado Máximo (5★)</button>
              <button class="sb-adm-btn green" data-act="starsZero">✓ Despistar / Zerar (0★)</button>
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

          <!-- 5. CRIAR INIMIGOS -->
          <div class="sb-admin-sec">
            <div class="sb-admin-sec-title">👾 Criar Inimigos (Spawn ao Lado do Jogador)</div>
            <div class="sb-admin-grid">
              <button class="sb-adm-btn red" data-spawn="federationsoldier">👮 Soldado da Federação</button>
              <button class="sb-adm-btn red" data-spawn="federationpatrolcar">🚓 Carro Voador Policial (5★)</button>
              <button class="sb-adm-btn purple" data-spawn="peacekeeperdrone">🛸 Drone Policial</button>
              <button class="sb-adm-btn purple" data-spawn="heavydrone">🤖 Drone Pesado</button>
              <button class="sb-adm-btn red" data-spawn="bobot">🦾 Robô de Batalha (Bobot)</button>
              <button class="sb-adm-btn gold" data-spawn="poptop">🦖 Poptop (Monstro Caça)</button>
              <button class="sb-adm-btn green" data-spawn="gleap">🟢 Gleap (Monstro Caça)</button>
              <button class="sb-adm-btn red" data-spawn="bandit">🏴‍☠️ Bandido Espacial</button>
              <button class="sb-adm-btn cyan" data-act="clearEnemies">🧹 Dispensar Viaturas/Inimigos</button>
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

  // Envia um comando de chat nativo de forma serializada e limpa para o motor OpenStarbound
  function sendSlashCommand(cmd) {
    state.cmdQueue = state.cmdQueue.then(async () => {
      if (!window.Module || typeof window.Module.ccall !== 'function') {
        setStatus('Motor do jogo ainda não inicializado.', true);
        return;
      }
      const canvas = document.getElementById('canvas');
      if (canvas) canvas.focus();
      // Abre chat (Return) -> injeta comando -> confirma (Return)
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

  function checkAdminAccess() {
    const email = String(window.__STARBOUND_TEST_STATE__?.loggedInEmail || '').trim().toLowerCase();
    const tele = window.__SPACEBOUND_BATTLE__?.getState()?.telemetry || null;
    const allowed = (email === ADMIN_EMAIL);
    state.isAdminUser = allowed;

    const fab = $('sb-admin-fab');
    if (fab) {
      fab.classList.toggle('visible', allowed && Boolean(tele && tele.uuid));
    }
    if (!allowed && state.open) {
      setOpen(false);
    }
    if (allowed && tele && state.open) {
      $('sba-pixels').textContent = String(tele.pixels ?? 0);
      $('sba-stars').textContent = `${tele.wantedStars || 0}★`;
      $('sba-lic').textContent = tele.pilotLicense ? 'APROVADA ✓' : 'NÃO';
      $('sba-ship').textContent = tele.shipSeized
        ? 'APREENDIDA'
        : (tele.shipDestroyed ? 'DESTRUÍDA' : `Nível ${tele.shipLevel || 0}`);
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
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense", true)');
        setStatus('Licença de Piloto (VR) concedida!');
        break;
      case 'removeLicense':
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense", false)');
        setStatus('Licença de Piloto removida.');
        break;
      case 'giveShip':
        await sendSlashCommand('/run player.setProperty("spacebound_pilotLicense",true); player.setProperty("spacebound_shipDestroyed",false); player.setProperty("spacebound_shipSeized",false); player.upgradeShip({shipLevel=3,maxFuel=1000,crewSize=2,shipSpeed=15.0,capabilities={"teleport","planetTravel","systemTravel"}})');
        setStatus('Nave Nível 3 completa (100% combustível e viagens liberadas) concedida!');
        break;
      case 'clearShipFlags':
        await sendSlashCommand('/run player.setProperty("spacebound_shipDestroyed",false); player.setProperty("spacebound_shipSeized",false)');
        setStatus('Status de destruição/apreensão da nave limpo!');
        break;
      case 'warpSpawn':
        callWasm('starbound_warp_spawnplanet');
        setStatus('Teletransportando para SpawnPlanet...');
        setOpen(false);
        break;
      case 'warpShip':
        callWasm('starbound_battle_warp_to_ship');
        setStatus('Subindo para sua nave...');
        setOpen(false);
        break;
      case 'starsUp':
        callWasm('starbound_police_add_crime', ['number'], [1]);
        setStatus('+1 estrela de procurado (Polícia da Federação)!');
        break;
      case 'starsMax':
        callWasm('starbound_police_add_crime', ['number'], [5]);
        setStatus('Nível de procurado definido para MÁXIMO (5★)!');
        break;
      case 'starsDown':
        await sendSlashCommand('/run local s=math.max(0,(player.getProperty("spacebound_wantedStars") or 0)-1); player.setProperty("spacebound_wantedStars",s); player.setProperty("spacebound_underPoliceAttack",s>0)');
        setStatus('-1 estrela de procurado!');
        break;
      case 'starsZero':
        await sendSlashCommand('/run world.sendEntityMessage(player.id(),"spacebound_evadeNow","Admin zerou seu nivel de procurado!")');
        setStatus('Polícia despistada — estrelas zeradas (0★)!');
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
        setStatus(state.godMode ? 'God Mode (/admin) ATIVADO (invencível, sem fome, energia infinita)!' : 'God Mode (/admin) DESATIVADO!');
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
        setStatus('Inimigos e viaturas próximos removidos no servidor!');
        break;
      case 'kitCombat':
        await sendSlashCommand('/run player.giveItem({name="commonassaultrifle",count=1}); player.giveItem({name="torch",count=20}); player.giveItem({name="bandage",count=15}); player.giveItem({name="liquidfuel",count=500})');
        setStatus('Kit Combate (Rifle + Tochas + Bandagens + 500 Erchius) entregue!');
        break;
      case 'kitMining':
        await sendSlashCommand('/run player.giveItem({name="coalore",count=20}); player.giveItem({name="copperore",count=20}); player.giveItem({name="ironore",count=20}); player.giveItem({name="silverore",count=20}); player.giveItem({name="torch",count=15})');
        setStatus('Kit Mineração & Fabricação entregue (Carvão, Cobre, Ferro, Prata, Tochas)!');
        break;
    }
  }

  async function setWeather(weatherId) {
    if (!state.isAdminUser) return;
    await ensureServerAdmin();
    await sendSlashCommand(`/setweather ${weatherId} force`);
    setStatus(`Clima alterado para "${weatherId}" (forçado no planeta atual)!`);
  }

  async function spawnEnemy(kind) {
    if (!state.isAdminUser) return;
    const seq = Date.now();
    await sendSlashCommand(`/run status.setStatusProperty("spacebound_adminSpawn", { kind = "${kind}", seq = ${seq} })`);
    setStatus(`Spawn server-side de "${kind}" enviado ao servidor (aparecendo ao seu lado)!`);
  }

  // Eventos de UI
  $('sb-admin-fab').addEventListener('click', () => setOpen(!state.open));
  $('sb-admin-close').addEventListener('click', () => setOpen(false));
  $('sb-admin-modal').addEventListener('click', (e) => {
    if (e.target === $('sb-admin-modal')) setOpen(false);
  });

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

  // Atalho F9 abre/fecha Painel Admin (somente para admin@teste.com!)
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F9' && state.isAdminUser) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(!state.open);
    } else if (e.code === 'Escape' && state.open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }, true);

  setInterval(checkAdminAccess, 500);

  window.__SPACEBOUND_ADMIN__ = {
    refresh: checkAdminAccess,
    open: () => setOpen(true),
    close: () => setOpen(false),
    isAdmin: () => state.isAdminUser,
  };
})();
