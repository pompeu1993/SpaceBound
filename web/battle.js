/**
 * SpaceBound Online — Controlador de Batalha Galáctica, Batalha Planetária,
 * Painel de Ataque da Nave, Alerta com Contagem Regressiva e Arena 2D Top-Down (Canhão de Plasma).
 */
(function () {
  'use strict';

  const st = {
    ws: null,
    wsOpen: false,
    telemetry: null,
    targets: [],
    panelOpen: false,
    dismissedEncounterUuid: null,
    alert: null, // { battleId, role, mode, modeLabel, locationLabel, opponentName, secondsLeft, teleported, isPoliceDefense }
    battle: null, // { battleId, mode, arenaW, arenaH, attackerUuid, defenderUuid, state, result, isPoliceAi }
    policeAi: null, // Estado da Batalha de Defesa 2D contra Espaçonaves da Federação Galáctica
    policeInterceptCooldownUntil: 0,
    policeShipTimer: 0,
    lastShownArrestSummary: '',
    lastShownEvadedMsg: '',
    evadedToastTimer: null,
    particles: [],
    shake: 0,
    stars: [],
    keys: new Set(),
    mouseCanvas: { x: 0, y: 0, active: false, down: false },
    touchJoy: { id: null, dx: 0, dy: 0 },
    touchFire: false,
    touchBoost: false,
  };

  for (let i = 0; i < 160; i++) {
    st.stars.push({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() < 0.2 ? 2 : 1.1,
      a: 0.35 + Math.random() * 0.65,
    });
  }

  // =========================================================================
  // Criação do DOM do Painel de Ataque, Alerta e Arena 2D Top-Down
  // =========================================================================
  const root = document.createElement('div');
  root.id = 'sb-battle-root';
  root.innerHTML = `
    <div id="sb-tactical-bar">
      <button id="sb-btn-attack-panel" class="sb-tac-btn" style="display:none">
        ⚔ Painel de Ataque <span id="sb-target-badge" class="sb-badge-count" style="display:none">0</span>
      </button>
      <button id="sb-btn-destroyed-info" class="sb-tac-btn destroyed" style="display:none">
        🛡 Nave Destruída — Seguro em SpawnPlanet
      </button>
      <button id="sb-btn-seized-info" class="sb-tac-btn destroyed" style="display:none;border-color:#ef4444;color:#fecaca">
        🚔 Nave Apreendida pela Federação — Libere em SpawnPlanet
      </button>
      <button id="sb-btn-return-spawn" class="sb-tac-btn" style="display:none">
        🏠 Voltar a SpawnPlanet
      </button>
      <button id="sb-btn-cyber-audio" class="sb-music-pill" style="display:none">🎵 CYBERPUNK: ON</button>
    </div>

    <div id="sb-wanted-hud">
      <div class="sb-wanted-title">🚔 POLÍCIA DA FEDERAÇÃO GALÁCTICA</div>
      <div id="sb-wanted-stars" class="sb-wanted-stars">☆☆☆☆☆</div>
      <div id="sb-wanted-sub" class="sb-wanted-sub"></div>
      <div id="sb-evasion-status" class="sb-evasion-status"></div>
      <div class="sb-evasion-bar-wrap"><div id="sb-evasion-bar-fill"></div></div>
    </div>

    <div id="sb-evaded-toast"></div>

    <div id="sb-arrest-modal">
      <div class="sb-alert-card">
        <div class="sb-alert-badge">🚔 PRESO PELA FEDERAÇÃO GALÁCTICA</div>
        <div class="sb-alert-title">VOCÊ FOI PRESO!</div>
        <div id="sb-arrest-summary" class="sb-alert-desc"></div>
        <button id="sb-arrest-close" class="sb-btn-teleport" style="margin-top:14px">ENTENDIDO (SPAWNPLANET)</button>
      </div>
    </div>

    <div id="sb-encounter-toast">
      <div>
        <div id="sb-enc-title" class="sb-enc-title">🌌 ENCONTRO GALÁCTICO!</div>
        <div id="sb-enc-sub" class="sb-enc-sub">Nave inimiga detectada na mesma rota!</div>
      </div>
      <div class="sb-enc-actions">
        <button id="sb-enc-attack-btn" class="sb-btn-danger">⚔ ATACAR</button>
        <button id="sb-enc-close-btn" class="sb-tac-btn" style="padding:6px 8px">✕</button>
      </div>
    </div>

    <div id="sb-attack-modal">
      <div class="sb-attack-card">
        <div class="sb-attack-head">
          <h2>⚔ PAINEL DE ATAQUE DA NAVE</h2>
          <button id="sb-attack-close" class="sb-tac-btn" style="padding:4px 9px">✕ Fechar</button>
        </div>
        <div class="sb-attack-body">
          <div class="sb-ship-specs">
            <div class="sb-spec-box"><div class="k">Arma Principal</div><div class="v">Canhão Plasma</div></div>
            <div class="sb-spec-box"><div class="k">Casco / Escudo</div><div class="v">100 / 50</div></div>
            <div class="sb-spec-box"><div class="k">Modo Atual</div><div id="sb-spec-mode" class="v">Órbita</div></div>
          </div>
          <div id="sb-attack-location" style="font-size:11px;color:#94a3b8;margin-bottom:8px"></div>
          <div style="font-size:12px;font-weight:700;color:#cbd5e1">Naves Próximas (Não-Amigos):</div>
          <div id="sb-target-list" class="sb-target-list"></div>
          <div id="sb-attack-error" style="font-size:12px;color:#f87171;margin-top:10px;min-height:16px"></div>
        </div>
      </div>
    </div>

    <div id="sb-defense-alert">
      <div class="sb-alert-card">
        <div id="sb-alert-badge" class="sb-alert-badge">🚨 ALERTA DE BATALHA</div>
        <div id="sb-alert-title" class="sb-alert-title">SUA NAVE ESTÁ SOB ATAQUE!</div>
        <div id="sb-alert-desc" class="sb-alert-desc"></div>
        <div id="sb-countdown-num" class="sb-countdown-num">15s</div>
        <button id="sb-btn-teleport-defend" class="sb-btn-teleport">🚀 TELEPORTAR DIRETO PARA A NAVE E DEFENDER</button>
      </div>
    </div>

    <div id="sb-battle-arena">
      <div class="sb-arena-hud">
        <div class="sb-hud-pilot">
          <div id="sb-hud-me-name" class="sb-hud-name">Sua Nave</div>
          <div class="sb-bar-wrap"><div id="sb-hud-me-hull" class="sb-bar-hull" style="width:100%"></div></div>
          <div class="sb-bar-shield"><div id="sb-hud-me-shield" class="sb-bar-shield-fill" style="width:100%"></div></div>
        </div>
        <div class="sb-hud-center">
          <div id="sb-hud-mode" class="sb-hud-mode">BATALHA ESPACIAL 2D</div>
          <div id="sb-hud-timer" class="sb-hud-timer">03:00</div>
        </div>
        <div class="sb-hud-pilot right">
          <div id="sb-hud-en-name" class="sb-hud-name">Adversário</div>
          <div class="sb-bar-wrap"><div id="sb-hud-en-hull" class="sb-bar-hull enemy" style="width:100%"></div></div>
          <div class="sb-bar-shield"><div id="sb-hud-en-shield" class="sb-bar-shield-fill" style="width:100%"></div></div>
        </div>
      </div>
      <div class="sb-arena-stage">
        <canvas id="sb-battle-canvas"></canvas>
        <div id="sb-arena-hint" class="sb-arena-controls-hint">WASD / Setas: Voar • Mouse: Mirar • Clique / Espaço: Canhão de Plasma • Shift: Impulso</div>
        <div id="sb-arena-touch">
          <div id="sb-arena-joy"><div id="sb-arena-knob"></div></div>
          <div class="sb-arena-touch-right">
            <button id="sb-arena-boost" class="sb-arena-boost-btn">⚡<br>IMPULSO</button>
            <button id="sb-arena-fire" class="sb-arena-fire-btn">🔥<br>PLASMA</button>
          </div>
        </div>
        <div id="sb-battle-result">
          <div id="sb-result-card" class="sb-result-card">
            <h2 id="sb-result-title">VITÓRIA!</h2>
            <p id="sb-result-desc"></p>
            <button id="sb-result-close" class="sb-btn-teleport">CONTINUAR</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  const $ = (id) => document.getElementById(id);
  const canvas = $('sb-battle-canvas');
  const ctx = canvas.getContext('2d');

  // =========================================================================
  // Conexão de Batalha: Supabase Realtime (Vercel/Online) ou /ws-battle (Local)
  // =========================================================================
  let supaTransport = null;

  function isLocalHostname() {
    const h = location.hostname || '';
    return h === 'localhost' || h === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
  }

  function shouldUseSupabaseBattle() {
    const sb = window.__SPACEBOUND_SUPABASE__;
    if (!sb || !sb.isConfigured()) return false;
    const cfg = sb.getConfig() || {};
    if (cfg.multiplayerMode === 'supabase') return true;
    return !isLocalHostname();
  }

  function connectWs() {
    if (supaTransport) return;
    if (shouldUseSupabaseBattle()) {
      supaTransport = window.__SPACEBOUND_SUPABASE__.createBattleTransport(handleServerMsg);
      st.wsOpen = true;
      if (st.telemetry) wsSend({ type: 'telemetry', ...st.telemetry });
      return;
    }
    // Em produção (ex: Vercel), aguarda /api/config configurar o Supabase Realtime em vez de tentar /ws-battle local
    if (!isLocalHostname()) return;

    if (st.ws && (st.ws.readyState === WebSocket.OPEN || st.ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws-battle`);
    st.ws = ws;
    ws.onopen = () => {
      st.wsOpen = true;
      if (st.telemetry) wsSend({ type: 'telemetry', ...st.telemetry });
    };
    ws.onmessage = (ev) => {
      try {
        handleServerMsg(JSON.parse(String(ev.data)));
      } catch {}
    };
    ws.onclose = () => {
      st.wsOpen = false;
      // Fallback automático para Supabase Realtime caso /ws-battle não exista no host
      if (window.__SPACEBOUND_SUPABASE__ && window.__SPACEBOUND_SUPABASE__.isConfigured()) {
        supaTransport = window.__SPACEBOUND_SUPABASE__.createBattleTransport(handleServerMsg);
        st.wsOpen = true;
        if (st.telemetry) wsSend({ type: 'telemetry', ...st.telemetry });
        return;
      }
      setTimeout(connectWs, 2500);
    };
    ws.onerror = () => {};
  }

  function wsSend(obj) {
    if (supaTransport) {
      supaTransport.send(obj);
      return;
    }
    if (st.ws && st.ws.readyState === WebSocket.OPEN) {
      st.ws.send(JSON.stringify(obj));
    }
  }

  function callWasm(fnName, argTypes = [], args = []) {
    try {
      if (window.Module && typeof window.Module.ccall === 'function') {
        window.Module.ccall(fnName, null, argTypes, args);
      }
    } catch {}
  }

  // =========================================================================
  // Telemetria recebida do motor C++ (a cada 400ms enquanto em jogo)
  // =========================================================================
  window.__spaceboundUpdateTelemetry = function (jsonStr) {
    try {
      const t = JSON.parse(jsonStr);
      st.telemetry = t;
      if (!st.ws) connectWs();
      wsSend({ type: 'telemetry', ...t });
      updateTacticalBar();
      updateWantedHudAndPoliceSpaceCheck();
      updateCyberpunkAudio();
      if (st.panelOpen) renderAttackPanel();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.spaceboundTelemetry = t;
      }
    } catch {}
  };

  function updateCyberpunkAudio() {
    const t = st.telemetry || {};
    const stars = Number(t.wantedStars) || 0;
    const inDanger = Boolean(stars > 0 || st.alert || (st.battle && !st.battle.result));
    const isPolice = Boolean(stars > 0 || st.alert?.isPoliceDefense || st.battle?.isPoliceAi);
    const wId = String(t.worldId || '');
    let fallbackTrack = 'menu';
    if (t.uuid) {
      if (wId.startsWith('InstanceWorld:spawnplanet')) fallbackTrack = 'tradepost';
      else fallbackTrack = 'space';
    }
    if (window.__SPACEBOUND_AUDIO__) {
      window.__SPACEBOUND_AUDIO__.setCombatMode(inDanger, isPolice);
    }
    const pill = $('sb-btn-cyber-audio');
    if (pill) {
      pill.style.display = inDanger ? 'inline-block' : 'none';
      const aud = window.__SPACEBOUND_AUDIO__?.getState();
      pill.textContent = aud?.muted ? '🔇 NCPD PROWL: OFF' : '🎵 NCPD PROWL: ON';
    }
  }

  function updateWantedHudAndPoliceSpaceCheck() {
    const t = st.telemetry || {};
    const stars = Math.max(0, Math.min(5, Number(t.wantedStars) || 0));
    const hud = $('sb-wanted-hud');
    if (stars > 0 && !st.battle) {
      hud.classList.add('visible');
      $('sb-wanted-stars').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
      const tierTxt = stars >= 5
        ? 'FORÇA MÁXIMA: Drones, Robôs e Naves!'
        : (stars >= 3 ? 'Horda + Drones Policiais!' : 'Carro Voador + Soldados!');
      const lootTxt = (t.stolenCount || t.crimePixels) ? ` • Roubo: ${t.stolenCount || 0} itens / ${t.crimePixels || 0} px` : '';
      $('sb-wanted-sub').textContent = tierTxt + lootTxt;

      const spotted = Boolean(t.policeSpotted);
      const evRem = Math.max(0, Number(t.evasionRemaining) || 0);
      const evMax = Math.max(1, Number(t.evasionMax) || 18);
      if (!spotted && !t.onOwnShip) {
        hud.classList.add('evading');
        const pct = Math.max(0, Math.min(100, ((evMax - evRem) / evMax) * 100));
        $('sb-evasion-status').textContent = `🕵 ESCONDIDO — Despistando em ${Math.ceil(evRem)}s (ou fuja do planeta!)`;
        $('sb-evasion-bar-fill').style.width = `${pct.toFixed(1)}%`;
      } else {
        hud.classList.remove('evading');
        $('sb-evasion-status').textContent = t.onOwnShip
          ? '🚀 ÓRBITA EM ALERTA — Fuja para outro planeta ou defenda a nave!'
          : '👁 AVISTADO! Saia da sombra do raio de vista dos soldados!';
        $('sb-evasion-bar-fill').style.width = '0%';
      }
    } else {
      hud.classList.remove('visible');
      hud.classList.remove('evading');
    }

    // Banner verde quando despista a Polícia da Federação (escondido ou fugindo do planeta!)
    if (t.lastEvadedMsg && t.lastEvadedMsg !== st.lastShownEvadedMsg && stars === 0) {
      st.lastShownEvadedMsg = t.lastEvadedMsg;
      const toast = $('sb-evaded-toast');
      toast.textContent = `✓ POLÍCIA DESPISTADA! ${t.lastEvadedMsg}`;
      toast.classList.add('visible');
      if (st.evadedToastTimer) clearTimeout(st.evadedToastTimer);
      st.evadedToastTimer = setTimeout(() => toast.classList.remove('visible'), 5500);
    }

    // Relatório de prisão recém-recebido (prisão em terra)
    if (t.lastArrestSummary && t.lastArrestSummary !== st.lastShownArrestSummary && stars === 0 && !st.battle) {
      st.lastShownArrestSummary = t.lastArrestSummary;
      $('sb-arrest-summary').textContent = t.lastArrestSummary;
      $('sb-arrest-modal').classList.add('visible');
    }

    // Se procurado E estiver na espaçonave E não estiver em batalha galáctica/planetária -> Interceptação da Frota da Federação!
    if (stars > 0 && t.onOwnShip && t.hasShip && !st.battle && !st.alert && Date.now() >= st.policeInterceptCooldownUntil) {
      st.policeShipTimer += 0.4;
      if (st.policeShipTimer >= 2.8) {
        st.policeShipTimer = 0;
        triggerPoliceSpaceInterception(stars);
      }
    } else if (!t.onOwnShip || stars === 0) {
      st.policeShipTimer = 0;
    }
  }

  function triggerPoliceSpaceInterception(stars) {
    st.panelOpen = false;
    $('sb-attack-modal').classList.remove('visible');
    $('sb-encounter-toast').classList.remove('visible');
    st.alert = {
      battleId: -999,
      isPoliceDefense: true,
      stars,
      mode: 'FEDERACAO',
      modeLabel: `Frota da Federação Galáctica (${'★'.repeat(stars)})`,
      opponentName: 'Polícia da Federação Galáctica',
      secondsLeft: 8,
      teleported: false,
    };
    $('sb-alert-badge').textContent = `🚔 INTERCEPTAÇÃO DA FEDERAÇÃO (${'★'.repeat(stars)})`;
    $('sb-alert-title').textContent = 'CONVOCADO PARA BATALHA DE DEFESA!';
    $('sb-alert-desc').textContent = stars >= 5
      ? 'NÍVEL MÁXIMO! Espaçonaves, Drones e Cruzador da Federação Galáctica cercaram sua nave! Se perder, você será PRESO e sua nave será APREENDIDA!'
      : 'Espaçonaves da Polícia da Federação Galáctica interceptaram sua nave em órbita! Defenda-se com os canhões de plasma ou seja preso!';
    $('sb-countdown-num').textContent = '8s';
    const btn = $('sb-btn-teleport-defend');
    btn.disabled = false;
    btn.textContent = '⚔ ASSUMIR CANHÕES DE PLASMA E DEFENDER';
    $('sb-defense-alert').classList.add('visible');
    updateCyberpunkAudio();

    if (st._policeCdInterval) clearInterval(st._policeCdInterval);
    st._policeCdInterval = setInterval(() => {
      if (!st.alert || !st.alert.isPoliceDefense) {
        clearInterval(st._policeCdInterval);
        return;
      }
      st.alert.secondsLeft--;
      $('sb-countdown-num').textContent = `${Math.max(0, st.alert.secondsLeft)}s`;
      if (st.alert.secondsLeft <= 0) {
        clearInterval(st._policeCdInterval);
        startPoliceSpaceDefenseBattle(st.alert.stars);
      }
    }, 1000);
  }

  function startPoliceSpaceDefenseBattle(stars) {
    if (st._policeCdInterval) clearInterval(st._policeCdInterval);
    st.alert = null;
    $('sb-defense-alert').classList.remove('visible');
    $('sb-battle-result').classList.remove('visible');

    const aw = 1400, ah = 850;
    const myUuid = st.telemetry?.uuid || 'me';
    const myName = st.telemetry?.name || 'Piloto';
    const enemies = [];
    const interceptorCount = stars >= 5 ? 3 : 2;
    for (let i = 0; i < interceptorCount; i++) {
      enemies.push({
        uuid: `fed_ship_${i}`,
        name: `Viatura Espacial Fed. #${i + 1}`,
        color: '#ef4444',
        isPolice: true,
        x: aw - 220 - (i % 2) * 80,
        y: 220 + i * 200,
        vx: 0, vy: 0, angle: Math.PI,
        hull: 55 + stars * 10, maxHull: 55 + stars * 10,
        shield: 25 + stars * 5, maxShield: 25 + stars * 5,
        fireCd: 0.8 + i * 0.4,
        speed: 195 + stars * 16,
      });
    }
    if (stars >= 3) {
      for (let d = 0; d < 2; d++) {
        enemies.push({
          uuid: `fed_drone_${d}`,
          name: `Drone Policial #${d + 1}`,
          color: '#3b82f6',
          isPolice: true,
          x: aw - 140,
          y: 160 + d * 520,
          vx: 0, vy: 0, angle: Math.PI,
          hull: 35, maxHull: 35, shield: 15, maxShield: 15,
          fireCd: 1.0 + d * 0.5,
          speed: 250,
        });
      }
    }
    if (stars >= 5) {
      enemies.push({
        uuid: 'fed_dreadnought',
        name: 'Cruzador da Federação (5★)',
        color: '#a855f7',
        isPolice: true,
        x: aw - 180,
        y: ah / 2,
        vx: 0, vy: 0, angle: Math.PI,
        hull: 140, maxHull: 140, shield: 60, maxShield: 60,
        fireCd: 0.7,
        speed: 135,
      });
    }

    st.policeAi = {
      stars,
      me: {
        uuid: myUuid, name: myName, color: '#38bdf8',
        x: 240, y: ah / 2, vx: 0, vy: 0, angle: 0,
        hull: 100, maxHull: 100, shield: 50, maxShield: 50,
        shieldDelay: 0, fireCd: 0, boostEnergy: 100, thrusting: false,
      },
      enemies,
      bolts: [],
      timeLeft: 180,
    };

    st.battle = {
      battleId: -999,
      isPoliceAi: true,
      mode: 'GALACTICA',
      arenaW: aw,
      arenaH: ah,
      state: null,
      result: null,
    };
    st.particles = [];
    st.shake = 0;
    $('sb-hud-mode').textContent = `🚔 DEFESA VS FEDERAÇÃO (${'★'.repeat(stars)})`;
    $('sb-battle-arena').classList.add('visible');
    const isTouch = Boolean(window.__STARBOUND_MOBILE__ && window.__STARBOUND_MOBILE__.getState().isTouchDevice);
    $('sb-arena-touch').classList.toggle('visible', isTouch);
    $('sb-arena-hint').style.display = isTouch ? 'none' : 'block';
    updateTacticalBar();
    updateCyberpunkAudio();
    resizeArenaCanvas();
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.inBattleArena = true;
      window.__STARBOUND_TEST_STATE__.inPoliceSpaceDefense = true;
    }
  }

  function stepPoliceAiBattle(dt) {
    const ai = st.policeAi;
    if (!ai || !st.battle || st.battle.result) return;
    const aw = st.battle.arenaW, ah = st.battle.arenaH;
    const me = ai.me;
    ai.timeLeft = Math.max(0, ai.timeLeft - dt);

    // Controles do jogador
    let mx = st.touchJoy.dx, my = st.touchJoy.dy;
    if (st.keys.has('KeyA') || st.keys.has('ArrowLeft')) mx -= 1;
    if (st.keys.has('KeyD') || st.keys.has('ArrowRight')) mx += 1;
    if (st.keys.has('KeyW') || st.keys.has('ArrowUp')) my -= 1;
    if (st.keys.has('KeyS') || st.keys.has('ArrowDown')) my += 1;
    const mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; }
    const boosting = (st.keys.has('ShiftLeft') || st.keys.has('ShiftRight') || st.touchBoost) && me.boostEnergy > 5 && mag > 0.1;
    me.boostEnergy = boosting ? Math.max(0, me.boostEnergy - 38 * dt) : Math.min(100, me.boostEnergy + 18 * dt);
    const accel = boosting ? 980 : 620;
    const maxSp = boosting ? 450 : 310;
    me.vx = (me.vx + mx * accel * dt) * Math.pow(0.22, dt);
    me.vy = (me.vy + my * accel * dt) * Math.pow(0.22, dt);
    const sp = Math.hypot(me.vx, me.vy);
    if (sp > maxSp) { me.vx = (me.vx / sp) * maxSp; me.vy = (me.vy / sp) * maxSp; }
    me.x = Math.max(34, Math.min(aw - 34, me.x + me.vx * dt));
    me.y = Math.max(34, Math.min(ah - 34, me.y + me.vy * dt));
    me.thrusting = mag > 0.15;

    const nearestEn = ai.enemies[0];
    if (st.mouseCanvas.active) {
      const tf = getArenaTransform();
      me.angle = Math.atan2((st.mouseCanvas.y - tf.oy) / tf.scale - me.y, (st.mouseCanvas.x - tf.ox) / tf.scale - me.x);
    } else if (nearestEn && (st.touchFire || st.keys.has('Space'))) {
      me.angle = Math.atan2(nearestEn.y - me.y, nearestEn.x - me.x);
    } else if (mag > 0.15) {
      me.angle = Math.atan2(my, mx);
    }

    me.shieldDelay = Math.max(0, me.shieldDelay - dt);
    if (me.shieldDelay <= 0 && me.shield < me.maxShield) me.shield = Math.min(me.maxShield, me.shield + 8 * dt);
    me.fireCd = Math.max(0, me.fireCd - dt);
    if ((st.mouseCanvas.down || st.keys.has('Space') || st.touchFire) && me.fireCd <= 0) {
      me.fireCd = 0.22;
      const cos = Math.cos(me.angle), sin = Math.sin(me.angle);
      ai.bolts.push({ owner: me.uuid, color: '#38bdf8', x: me.x + cos * 30, y: me.y + sin * 30, vx: cos * 740, vy: sin * 740, life: 1.6, dmg: 16 });
    }

    // IA das Espaçonaves da Federação Galáctica
    for (const en of ai.enemies) {
      const dx = me.x - en.x, dy = me.y - en.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      en.angle = Math.atan2(dy, dx);
      const desiredDist = 260;
      const dir = dist > desiredDist ? 1 : (dist < 160 ? -0.6 : 0.2);
      const strafe = Math.sin(performance.now() * 0.0015 + en.y) * 0.65;
      en.vx = ((dx / dist) * dir - (dy / dist) * strafe) * en.speed;
      en.vy = ((dy / dist) * dir + (dx / dist) * strafe) * en.speed;
      en.x = Math.max(36, Math.min(aw - 36, en.x + en.vx * dt));
      en.y = Math.max(36, Math.min(ah - 36, en.y + en.vy * dt));
      en.thrusting = true;

      en.fireCd -= dt;
      if (en.fireCd <= 0 && dist < 760) {
        en.fireCd = Math.max(0.55, 1.45 - ai.stars * 0.14);
        const spread = (Math.random() - 0.5) * 0.16;
        const a = en.angle + spread;
        ai.bolts.push({ owner: en.uuid, color: '#ef4444', x: en.x + Math.cos(a) * 28, y: en.y + Math.sin(a) * 28, vx: Math.cos(a) * 560, vy: Math.sin(a) * 560, life: 1.8, dmg: 7 + ai.stars });
      }
    }

    // Colisão de projéteis de plasma
    const aliveBolts = [];
    for (const b of ai.bolts) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < 0 || b.x > aw || b.y < 0 || b.y > ah) continue;
      let hit = false;
      if (b.owner === me.uuid) {
        for (const en of ai.enemies) {
          if (Math.hypot(en.x - b.x, en.y - b.y) <= 30) {
            hit = true;
            let dmg = b.dmg;
            if (en.shield > 0) { const ab = Math.min(en.shield, dmg); en.shield -= ab; dmg -= ab; spawnImpactParticles(b.x, b.y, '#38bdf8', 8); }
            if (dmg > 0) { en.hull = Math.max(0, en.hull - dmg); spawnImpactParticles(b.x, b.y, '#f97316', 14); }
            break;
          }
        }
      } else if (Math.hypot(me.x - b.x, me.y - b.y) <= 28) {
        hit = true;
        me.shieldDelay = 3.5;
        st.shake = 6;
        let dmg = b.dmg;
        if (me.shield > 0) { const ab = Math.min(me.shield, dmg); me.shield -= ab; dmg -= ab; spawnImpactParticles(b.x, b.y, '#38bdf8', 8); }
        if (dmg > 0) { me.hull = Math.max(0, me.hull - dmg); spawnImpactParticles(b.x, b.y, '#ef4444', 14); }
      }
      if (!hit) aliveBolts.push(b);
    }
    ai.bolts = aliveBolts;
    ai.enemies = ai.enemies.filter((e) => e.hull > 0);

    // Monta snapshot compatível com o renderizador 2D Top-Down
    const totalEnHull = ai.enemies.reduce((acc, e) => acc + e.hull, 0);
    const totalEnMax = ai.enemies.reduce((acc, e) => acc + e.maxHull, 0) || 1;
    st.battle.state = {
      timeLeft: Math.ceil(ai.timeLeft),
      ships: [me, ...ai.enemies],
      bolts: ai.bolts,
    };

    $('sb-hud-me-name').textContent = `🚀 ${me.name} — Casco ${Math.round(me.hull)}% | Escudo ${Math.round(me.shield)}`;
    $('sb-hud-me-hull').style.width = `${Math.max(0, (me.hull / me.maxHull) * 100)}%`;
    $('sb-hud-me-shield').style.width = `${Math.max(0, (me.shield / me.maxShield) * 100)}%`;
    $('sb-hud-en-name').textContent = `🚔 Frota Federação (${ai.enemies.length} naves restantes)`;
    $('sb-hud-en-hull').style.width = `${Math.max(0, (totalEnHull / totalEnMax) * 100)}%`;
    $('sb-hud-en-shield').style.width = '100%';
    const sec = Math.max(0, Math.ceil(ai.timeLeft));
    $('sb-hud-timer').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

    if (ai.enemies.length === 0) {
      st.battle.result = { victory: true, isPoliceAi: true };
      st.policeInterceptCooldownUntil = Date.now() + 45000;
      $('sb-result-card').classList.remove('defeat');
      $('sb-result-title').textContent = '🏆 BLOQUEIO DA FEDERAÇÃO ROMPIDO!';
      $('sb-result-desc').textContent = 'Você destruiu a frota interceptadora da Polícia da Federação Galáctica! Recompensa: +300 Pixels.';
      $('sb-result-close').textContent = 'VOLTAR PARA SUA NAVE';
      callWasm('starbound_battle_on_victory', ['number'], [300]);
      $('sb-battle-result').classList.add('visible');
    } else if (me.hull <= 0) {
      st.battle.result = { victory: false, isPoliceAi: true, arrested: true };
      $('sb-result-card').classList.add('defeat');
      $('sb-result-title').textContent = '🚔 PRESO PELA FEDERAÇÃO GALÁCTICA!';
      $('sb-result-desc').textContent = 'Sua nave foi derrotada pela frota policial! Todos os itens roubados e ganhos/experiência do roubo foram confiscados, e sua nave foi APREENDIDA. Retornando para SpawnPlanet!';
      $('sb-result-close').textContent = 'IR PARA SPAWNPLANET';
      callWasm('starbound_police_on_arrest');
      $('sb-battle-result').classList.add('visible');
      updateCyberpunkAudio();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.lastPoliceArrest = true;
      }
    }
  }

  function updateTacticalBar() {
    const t = st.telemetry;
    const bar = $('sb-tactical-bar');
    if (!t || !t.uuid || st.battle) {
      bar.classList.remove('visible');
      return;
    }
    bar.classList.add('visible');

    const btnAtk = $('sb-btn-attack-panel');
    const btnDest = $('sb-btn-destroyed-info');
    const btnSeized = $('sb-btn-seized-info');
    const btnRet = $('sb-btn-return-spawn');
    const badge = $('sb-target-badge');

    if (t.hasShip && !t.shipDestroyed && !t.shipSeized) {
      btnAtk.style.display = 'inline-flex';
      btnDest.style.display = 'none';
      btnSeized.style.display = 'none';
      if (st.targets.length > 0) {
        btnAtk.classList.add('attack-hot');
        badge.style.display = 'inline-block';
        badge.textContent = String(st.targets.length);
      } else {
        btnAtk.classList.remove('attack-hot');
        badge.style.display = 'none';
      }
    } else if (t.shipSeized) {
      btnAtk.style.display = 'none';
      btnDest.style.display = 'none';
      btnSeized.style.display = 'inline-flex';
    } else if (t.shipDestroyed) {
      btnAtk.style.display = 'none';
      btnDest.style.display = 'inline-flex';
      btnSeized.style.display = 'none';
    } else {
      btnAtk.style.display = 'none';
      btnDest.style.display = 'none';
      btnSeized.style.display = 'none';
    }

    const inSpawn = String(t.worldId || '').startsWith('InstanceWorld:spawnplanet');
    const inVr = String(t.worldId || '').startsWith('InstanceWorld:vrtutorial');
    btnRet.style.display = (!t.hasShip && !inSpawn && !inVr) ? 'inline-flex' : 'none';
  }

  function updateEncounterToast() {
    const toast = $('sb-encounter-toast');
    if (st.battle || st.alert || st.panelOpen || st.targets.length === 0) {
      toast.classList.remove('visible');
      return;
    }
    // Prioriza encontro de Batalha Galáctica (mesma rota) ou Batalha Planetária
    const preferred = st.targets.find((x) => x.mode === 'GALACTICA') || st.targets[0];
    if (!preferred || preferred.uuid === st.dismissedEncounterUuid) {
      toast.classList.remove('visible');
      return;
    }
    $('sb-enc-title').textContent = preferred.mode === 'GALACTICA'
      ? '🌌 ENCONTRO GALÁCTICO NA ROTA DE VIAGEM!'
      : '🪐 NAVE INIMIGA NA ÓRBITA DO MESMO PLANETA!';
    $('sb-enc-sub').textContent = `${preferred.name} (${preferred.locationLabel}) — Deseja iniciar ataque?`;
    $('sb-enc-attack-btn').dataset.targetUuid = preferred.uuid;
    $('sb-enc-attack-btn').dataset.mode = preferred.mode;
    toast.classList.add('visible');
  }

  function renderAttackPanel() {
    const t = st.telemetry || {};
    $('sb-spec-mode').textContent = t.flying ? 'Rota Galáctica' : 'Órbita Planetária';
    $('sb-attack-location').textContent = t.flying
      ? `Em viagem no Sistema [${t.systemCoord || '?'}] — Verificando naves na mesma rota...`
      : `Órbita atual: ${t.shipCoord || 'Sistema Solar'} • Local: ${t.onOwnShip ? 'A bordo da nave' : 'Fora da nave'}`;

    const listEl = $('sb-target-list');
    if (st.targets.length === 0) {
      listEl.innerHTML = `<div class="sb-empty-targets">Nenhuma nave inimiga (não-amiga) detectada próxima.<br><br>Encontre outros jogadores na <b>mesma rota de viagem</b> (Batalha Galáctica) ou <b>sobre o mesmo planeta</b> (Batalha Planetária) para iniciar o ataque!</div>`;
      return;
    }
    listEl.innerHTML = '';
    for (const trg of st.targets) {
      const row = document.createElement('div');
      row.className = 'sb-target-row';
      row.innerHTML = `
        <div>
          <div class="sb-target-name">🚀 ${escapeHtml(trg.name)}</div>
          <div class="sb-target-mode ${trg.mode === 'GALACTICA' ? 'galactica' : 'planetaria'}">
            ${trg.mode === 'GALACTICA' ? '🌌 BATALHA GALÁCTICA — Mesma Rota' : '🪐 BATALHA PLANETÁRIA — Mesmo Planeta'}
          </div>
          <div class="sb-target-loc">${escapeHtml(trg.locationLabel || '')}</div>
        </div>
        <button class="sb-btn-danger">⚔ INICIAR ATAQUE</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        initiateAttack(trg.uuid, trg.mode);
      });
      listEl.appendChild(row);
    }
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function initiateAttack(targetUuid, mode) {
    $('sb-attack-error').textContent = '';
    wsSend({ type: 'initiate_attack', targetUuid, mode });
  }

  // =========================================================================
  // Mensagens recebidas do Coordenador de Batalha
  // =========================================================================
  function handleServerMsg(msg) {
    if (msg.type === 'nearby_targets') {
      st.targets = Array.isArray(msg.targets) ? msg.targets : [];
      if (st.targets.length === 0) st.dismissedEncounterUuid = null;
      updateTacticalBar();
      updateEncounterToast();
      if (st.panelOpen) renderAttackPanel();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.nearbyTargets = st.targets;
      }
      return;
    }

    if (msg.type === 'attack_error') {
      $('sb-attack-error').textContent = msg.error || 'Não foi possível iniciar o ataque.';
      return;
    }

    if (msg.type === 'battle_alert') {
      st.panelOpen = false;
      $('sb-attack-modal').classList.remove('visible');
      $('sb-encounter-toast').classList.remove('visible');
      st.alert = { ...msg, teleported: false };
      $('sb-alert-badge').textContent = msg.mode === 'GALACTICA' ? '🚨 ALERTA: BATALHA GALÁCTICA' : '🚨 ALERTA: BATALHA PLANETÁRIA';
      $('sb-alert-title').textContent = msg.role === 'defender'
        ? `SUA NAVE ESTÁ SOB ATAQUE DE ${String(msg.opponentName || '').toUpperCase()}!`
        : `ATAQUE INICIADO CONTRA ${String(msg.opponentName || '').toUpperCase()}!`;
      $('sb-alert-desc').textContent = msg.role === 'defender'
        ? `${msg.modeLabel} em ${msg.locationLabel}. Teleporte direto para sua nave antes que a contagem chegue a zero para assumir os canhões de plasma!`
        : `${msg.modeLabel} em ${msg.locationLabel}. Prepare sua nave e clique abaixo para ir direto à cabine de combate!`;
      $('sb-countdown-num').textContent = `${msg.secondsLeft}s`;
      const btn = $('sb-btn-teleport-defend');
      btn.disabled = false;
      btn.textContent = '🚀 TELEPORTAR DIRETO PARA A NAVE E DEFENDER';
      $('sb-defense-alert').classList.add('visible');
      updateCyberpunkAudio();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.battleAlert = st.alert;
      }
      return;
    }

    if (msg.type === 'battle_countdown') {
      if (st.alert && st.alert.battleId === msg.battleId) {
        st.alert.secondsLeft = msg.secondsLeft;
        $('sb-countdown-num').textContent = `${msg.secondsLeft}s`;
      }
      return;
    }

    if (msg.type === 'battle_start') {
      st.alert = null;
      $('sb-defense-alert').classList.remove('visible');
      $('sb-battle-result').classList.remove('visible');
      st.battle = {
        battleId: msg.battleId,
        mode: msg.mode,
        arenaW: msg.arenaW || 1400,
        arenaH: msg.arenaH || 850,
        attackerUuid: msg.attackerUuid,
        defenderUuid: msg.defenderUuid,
        state: null,
        result: null,
      };
      st.particles = [];
      st.shake = 0;
      $('sb-hud-mode').textContent = msg.mode === 'GALACTICA' ? '🌌 BATALHA GALÁCTICA 2D' : '🪐 BATALHA PLANETÁRIA 2D';
      $('sb-battle-arena').classList.add('visible');
      const isTouch = Boolean(window.__STARBOUND_MOBILE__ && window.__STARBOUND_MOBILE__.getState().isTouchDevice);
      $('sb-arena-touch').classList.toggle('visible', isTouch);
      $('sb-arena-hint').style.display = isTouch ? 'none' : 'block';
      updateTacticalBar();
      updateCyberpunkAudio();
      resizeArenaCanvas();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.inBattleArena = true;
      }
      return;
    }

    if (msg.type === 'battle_state') {
      if (!st.battle || st.battle.battleId !== msg.battleId) return;
      st.battle.state = msg;
      updateArenaHud(msg);
      if (Array.isArray(msg.events)) {
        for (const ev of msg.events) {
          spawnImpactParticles(ev.x, ev.y, ev.type === 'shield_hit' ? '#38bdf8' : '#f97316', ev.type === 'shield_hit' ? 10 : 16);
          if (st.telemetry && ev.target === st.telemetry.uuid) st.shake = 7;
        }
      }
      return;
    }

    if (msg.type === 'battle_result') {
      if (st.battle) st.battle.result = msg;
      const card = $('sb-result-card');
      card.classList.toggle('defeat', !msg.victory);
      if (msg.victory) {
        $('sb-result-title').textContent = '🏆 VITÓRIA NA BATALHA ESPACIAL!';
        $('sb-result-desc').textContent = `Você derrotou ${msg.opponentName} (${msg.reason}). Recompensa recebida: +${msg.rewardPixels || 250} Pixels!`;
        $('sb-result-close').textContent = 'VOLTAR PARA SUA NAVE';
        callWasm('starbound_battle_on_victory', ['number'], [msg.rewardPixels || 250]);
      } else {
        $('sb-result-title').textContent = '💥 SUA NAVE FOI DESTRUÍDA!';
        $('sb-result-desc').textContent = `${msg.opponentName} destruiu sua nave! Você foi enviado de volta a SpawnPlanet. Fale com o Corretor de Seguros (Seguro de Naves) para reconstruí-la — até lá, seu spawn permanecerá no Trade Post.`;
        $('sb-result-close').textContent = 'RETORNAR A SPAWNPLANET';
        callWasm('starbound_battle_on_defeat');
      }
      $('sb-battle-result').classList.add('visible');
      updateCyberpunkAudio();
      if (window.__STARBOUND_TEST_STATE__) {
        window.__STARBOUND_TEST_STATE__.lastBattleResult = msg;
      }
    }
  }

  function updateArenaHud(snap) {
    const myUuid = st.telemetry?.uuid;
    const me = (snap.ships || []).find((s) => s.uuid === myUuid) || snap.ships?.[0];
    const en = (snap.ships || []).find((s) => s.uuid !== me?.uuid);
    if (me) {
      $('sb-hud-me-name').textContent = `🚀 ${me.name} (Você) — Casco ${me.hull}% | Escudo ${me.shield}`;
      $('sb-hud-me-hull').style.width = `${Math.max(0, (me.hull / me.maxHull) * 100)}%`;
      $('sb-hud-me-shield').style.width = `${Math.max(0, (me.shield / me.maxShield) * 100)}%`;
    }
    if (en) {
      $('sb-hud-en-name').textContent = `${en.name} (Inimigo) — Casco ${en.hull}% | Escudo ${en.shield} 🎯`;
      $('sb-hud-en-hull').style.width = `${Math.max(0, (en.hull / en.maxHull) * 100)}%`;
      $('sb-hud-en-shield').style.width = `${Math.max(0, (en.shield / en.maxShield) * 100)}%`;
    }
    const sec = Math.max(0, Number(snap.timeLeft) || 0);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    $('sb-hud-timer').textContent = `${mm}:${ss}`;
  }

  // =========================================================================
  // Eventos de UI
  // =========================================================================
  $('sb-btn-attack-panel').addEventListener('click', () => {
    st.panelOpen = !st.panelOpen;
    $('sb-attack-modal').classList.toggle('visible', st.panelOpen);
    if (st.panelOpen) {
      $('sb-encounter-toast').classList.remove('visible');
      renderAttackPanel();
    }
  });
  $('sb-attack-close').addEventListener('click', () => {
    st.panelOpen = false;
    $('sb-attack-modal').classList.remove('visible');
    if (window.__focusGameCanvas__) window.__focusGameCanvas__();
  });
  $('sb-btn-destroyed-info').addEventListener('click', () => {
    if (st.telemetry && !String(st.telemetry.worldId || '').startsWith('InstanceWorld:spawnplanet')) {
      callWasm('starbound_warp_spawnplanet');
    } else {
      alert('Sua nave foi destruída em combate! Fale com o Corretor de Seguros (NPC ao lado do Vendedor de Naves em SpawnPlanet) para pagar o seguro e reconstruir sua nave.');
    }
  });
  $('sb-btn-seized-info').addEventListener('click', () => {
    if (st.telemetry && !String(st.telemetry.worldId || '').startsWith('InstanceWorld:spawnplanet')) {
      callWasm('starbound_warp_spawnplanet');
    } else {
      alert('Sua nave foi APREENDIDA pela Polícia da Federação Galáctica! Fale com o Corretor de Seguros / Liberação de Naves em SpawnPlanet para pagar a multa e recuperar sua nave.');
    }
  });
  $('sb-btn-cyber-audio').addEventListener('click', () => {
    if (window.__SPACEBOUND_AUDIO__) {
      window.__SPACEBOUND_AUDIO__.toggleMute();
      updateCyberpunkAudio();
    }
  });
  $('sb-arrest-close').addEventListener('click', () => {
    $('sb-arrest-modal').classList.remove('visible');
    if (window.__focusGameCanvas__) window.__focusGameCanvas__();
  });
  $('sb-btn-return-spawn').addEventListener('click', () => {
    callWasm('starbound_warp_spawnplanet');
  });
  $('sb-enc-attack-btn').addEventListener('click', (e) => {
    const uid = e.currentTarget.dataset.targetUuid;
    const mode = e.currentTarget.dataset.mode;
    if (uid) initiateAttack(uid, mode);
  });
  $('sb-enc-close-btn').addEventListener('click', () => {
    st.dismissedEncounterUuid = $('sb-enc-attack-btn').dataset.targetUuid || null;
    $('sb-encounter-toast').classList.remove('visible');
  });
  $('sb-btn-teleport-defend').addEventListener('click', () => {
    if (!st.alert) return;
    if (st.alert.isPoliceDefense) {
      startPoliceSpaceDefenseBattle(st.alert.stars);
      return;
    }
    st.alert.teleported = true;
    const btn = $('sb-btn-teleport-defend');
    btn.disabled = true;
    btn.textContent = '✓ TELEPORTADO PARA A NAVE — PREPARANDO CANHÕES DE PLASMA...';
    callWasm('starbound_battle_warp_to_ship');
    wsSend({ type: 'teleport_ready', battleId: st.alert.battleId });
  });
  $('sb-result-close').addEventListener('click', () => {
    st.battle = null;
    st.policeAi = null;
    $('sb-battle-result').classList.remove('visible');
    $('sb-battle-arena').classList.remove('visible');
    updateTacticalBar();
    updateCyberpunkAudio();
    if (window.__STARBOUND_TEST_STATE__) {
      window.__STARBOUND_TEST_STATE__.inBattleArena = false;
      window.__STARBOUND_TEST_STATE__.inPoliceSpaceDefense = false;
    }
    if (window.__focusGameCanvas__) window.__focusGameCanvas__();
  });

  // =========================================================================
  // Entrada de Teclado, Mouse e Touch na Arena 2D Top-Down
  // =========================================================================
  window.addEventListener('keydown', (e) => {
    if (st.battle && !st.battle.result) {
      st.keys.add(e.code);
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    // Atalho K abre/fecha Painel de Ataque se tiver nave e não estiver digitando
    if (e.code === 'KeyK' && st.telemetry?.hasShip && !st.telemetry?.shipDestroyed) {
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
      if (window.__STARBOUND_MOBILE__ && window.__STARBOUND_MOBILE__.getState().engineTextInputActive) return;
      $('sb-btn-attack-panel').click();
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    st.keys.delete(e.code);
  }, true);

  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    st.mouseCanvas.x = e.clientX - r.left;
    st.mouseCanvas.y = e.clientY - r.top;
    st.mouseCanvas.active = true;
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) st.mouseCanvas.down = true;
  });
  window.addEventListener('mouseup', () => { st.mouseCanvas.down = false; });

  // Touch joystick + Plasma + Impulso
  const joyEl = $('sb-arena-joy');
  const knobEl = $('sb-arena-knob');
  joyEl.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    st.touchJoy.id = t.identifier;
    updateTouchJoy(t);
  }, { passive: false });
  joyEl.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === st.touchJoy.id) updateTouchJoy(t);
    }
  }, { passive: false });
  const endJoy = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === st.touchJoy.id) {
        st.touchJoy.id = null; st.touchJoy.dx = 0; st.touchJoy.dy = 0;
        knobEl.style.transform = 'translate(0px, 0px)';
      }
    }
  };
  joyEl.addEventListener('touchend', endJoy);
  joyEl.addEventListener('touchcancel', endJoy);

  function updateTouchJoy(t) {
    const r = joyEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const maxR = r.width * 0.38;
    let dx = t.clientX - cx;
    let dy = t.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
    st.touchJoy.dx = dx / maxR;
    st.touchJoy.dy = dy / maxR;
    knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  const bindHold = (el, key) => {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); st[key] = true; }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); st[key] = false; }, { passive: false });
    el.addEventListener('touchcancel', () => { st[key] = false; });
    el.addEventListener('mousedown', () => { st[key] = true; });
    el.addEventListener('mouseup', () => { st[key] = false; });
  };
  bindHold($('sb-arena-fire'), 'touchFire');
  bindHold($('sb-arena-boost'), 'touchBoost');

  // Envia input de combate a 30 Hz
  setInterval(() => {
    if (!st.battle || st.battle.result) return;
    let moveX = st.touchJoy.dx;
    let moveY = st.touchJoy.dy;
    if (st.keys.has('KeyA') || st.keys.has('ArrowLeft')) moveX -= 1;
    if (st.keys.has('KeyD') || st.keys.has('ArrowRight')) moveX += 1;
    if (st.keys.has('KeyW') || st.keys.has('ArrowUp')) moveY -= 1;
    if (st.keys.has('KeyS') || st.keys.has('ArrowDown')) moveY += 1;

    let hasAim = false;
    let aimAngle = 0;
    const myUuid = st.telemetry?.uuid;
    const me = st.battle.state?.ships?.find((s) => s.uuid === myUuid);
    const en = st.battle.state?.ships?.find((s) => s.uuid !== myUuid);

    if (st.mouseCanvas.active && me) {
      const tf = getArenaTransform();
      const wx = (st.mouseCanvas.x - tf.ox) / tf.scale;
      const wy = (st.mouseCanvas.y - tf.oy) / tf.scale;
      aimAngle = Math.atan2(wy - me.y, wx - me.x);
      hasAim = true;
    } else if (st.touchFire && me && en) {
      // Assistência suave de mira no mobile ao segurar PLASMA
      aimAngle = Math.atan2(en.y - me.y, en.x - me.x);
      hasAim = true;
    }

    const fire = st.mouseCanvas.down || st.keys.has('Space') || st.touchFire;
    const boost = st.keys.has('ShiftLeft') || st.keys.has('ShiftRight') || st.touchBoost;
    wsSend({
      type: 'battle_input',
      battleId: st.battle.battleId,
      moveX,
      moveY,
      aimAngle,
      hasAim,
      fire,
      boost,
    });
  }, 33);

  // =========================================================================
  // Renderização 60 FPS Top-Down 2D (Canhão de Plasma, Naves, Planeta / Rota)
  // =========================================================================
  function resizeArenaCanvas() {
    const p = canvas.parentElement;
    if (!p) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(p.clientWidth * dpr));
    canvas.height = Math.max(1, Math.floor(p.clientHeight * dpr));
  }
  window.addEventListener('resize', () => { if (st.battle) resizeArenaCanvas(); });

  function getArenaTransform() {
    const r = canvas.getBoundingClientRect();
    const aw = st.battle?.arenaW || 1400;
    const ah = st.battle?.arenaH || 850;
    const scale = Math.min(r.width / aw, r.height / ah);
    const ox = (r.width - aw * scale) / 2;
    const oy = (r.height - ah * scale) / 2;
    return { scale, ox, oy, cssW: r.width, cssH: r.height };
  }

  function spawnImpactParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 50 + Math.random() * 210;
      st.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        color,
        r: 2 + Math.random() * 3,
      });
    }
  }

  function drawTopDownShip(s, isMe) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle);

    // Chamas dos propulsores traseiros
    if (s.thrusting) {
      const flicker = 14 + Math.random() * 14;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-22, -9); ctx.lineTo(-22 - flicker, -6); ctx.lineTo(-22, -3);
      ctx.moveTo(-22, 3); ctx.lineTo(-22 - flicker, 6); ctx.lineTo(-22, 9);
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(-22, -7); ctx.lineTo(-22 - flicker * 0.55, -6); ctx.lineTo(-22, -5);
      ctx.moveTo(-22, 5); ctx.lineTo(-22 - flicker * 0.55, 6); ctx.lineTo(-22, 7);
      ctx.fill();
    }

    // Asas laterais vista de cima
    ctx.fillStyle = isMe ? '#1d4ed8' : '#b91c1c';
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.lineTo(-16, -26);
    ctx.lineTo(-22, -20);
    ctx.lineTo(-14, -8);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(6, 10);
    ctx.lineTo(-16, 26);
    ctx.lineTo(-22, 20);
    ctx.lineTo(-14, 8);
    ctx.closePath();
    ctx.fill(); ctx.stroke();

    // Canhões de Plasma duplos na proa
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(14, -10, 12, 3);
    ctx.fillRect(14, 7, 12, 3);
    ctx.fillStyle = s.color;
    ctx.fillRect(24, -10, 4, 3);
    ctx.fillRect(24, 7, 4, 3);

    // Casco central metálico vista de cima
    const hullGrad = ctx.createLinearGradient(0, -14, 0, 14);
    hullGrad.addColorStop(0, '#f8fafc');
    hullGrad.addColorStop(0.5, '#cbd5e1');
    hullGrad.addColorStop(1, '#64748b');
    ctx.fillStyle = hullGrad;
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(12, -11);
    ctx.lineTo(-18, -11);
    ctx.lineTo(-24, -5);
    ctx.lineTo(-24, 5);
    ctx.lineTo(-18, 11);
    ctx.lineTo(12, 11);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = isMe ? '#38bdf8' : '#fb923c';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cabine de comando (canopy)
    ctx.fillStyle = isMe ? '#38bdf8' : '#fbbf24';
    ctx.beginPath();
    ctx.ellipse(6, 0, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Giroflex azul/vermelho piscando em espaçonaves da Polícia da Federação!
    if (s.isPolice) {
      const flashBlue = Math.floor(performance.now() / 160) % 2 === 0;
      ctx.fillStyle = flashBlue ? '#3b82f6' : '#ef4444';
      ctx.beginPath();
      ctx.arc(-6, -5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = flashBlue ? '#ef4444' : '#3b82f6';
      ctx.beginPath();
      ctx.arc(-6, 5, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Bolha de escudo energético se escudo > 0
    if (s.shield > 0) {
      ctx.strokeStyle = isMe ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 146, 60, 0.45)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    // Nome e barra de vida flutuante
    ctx.save();
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isMe ? '#7dd3fc' : '#fdba74';
    ctx.fillText(s.name, s.x, s.y - 42);
    ctx.fillStyle = 'rgba(15,23,42,0.85)';
    ctx.fillRect(s.x - 28, s.y - 38, 56, 5);
    ctx.fillStyle = isMe ? '#22c55e' : '#ef4444';
    ctx.fillRect(s.x - 28, s.y - 38, 56 * Math.max(0, s.hull / s.maxHull), 5);
    ctx.restore();
  }

  let lastFrameMs = performance.now();
  function renderLoop(now) {
    requestAnimationFrame(renderLoop);
    if (!st.battle) return;

    const dt = Math.min(0.05, (now - lastFrameMs) / 1000);
    lastFrameMs = now;
    if (st.battle.isPoliceAi) {
      stepPoliceAiBattle(dt);
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width;
    const h = canvas.height;
    const aw = st.battle.arenaW || 1400;
    const ah = st.battle.arenaH || 850;
    const scale = Math.min(w / aw, h / ah);
    const ox = (w - aw * scale) / 2;
    const oy = (h - ah * scale) / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#030712';
    ctx.fillRect(0, 0, w, h);

    // Fundo estrelado
    for (const star of st.stars) {
      ctx.fillStyle = `rgba(226, 232, 240, ${star.a})`;
      ctx.fillRect(star.x * w, star.y * h, star.r * dpr, star.r * dpr);
    }

    ctx.save();
    let sx = 0, sy = 0;
    if (st.shake > 0.2) {
      sx = (Math.random() - 0.5) * st.shake * 2 * dpr;
      sy = (Math.random() - 0.5) * st.shake * 2 * dpr;
      st.shake *= 0.86;
    }
    ctx.translate(ox + sx, oy + sy);
    ctx.scale(scale, scale);

    // Fundo temático: Batalha Planetária (planeta gigante abaixo visto de cima) vs Galáctica (corredor de viagem FTL)
    if (st.battle.mode === 'PLANETARIA') {
      const grad = ctx.createRadialGradient(aw * 0.5, ah * 0.5, 40, aw * 0.5, ah * 0.5, 340);
      grad.addColorStop(0, '#1e3a5f');
      grad.addColorStop(0.55, '#14532d');
      grad.addColorStop(0.85, '#0c4a6e');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(aw * 0.5, ah * 0.5, 340, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(aw * 0.5, ah * 0.5, 290, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Linhas de rota galáctica FTL
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.16)';
      ctx.lineWidth = 2;
      for (let y = 120; y < ah; y += 140) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(aw, y); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
      for (let x = 140; x < aw; x += 220) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ah); ctx.stroke();
      }
    }

    // Borda do campo de força da arena
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, aw - 8, ah - 8);

    // Projéteis de Canhão de Plasma
    const snap = st.battle.state;
    if (snap && Array.isArray(snap.bolts)) {
      for (const b of snap.bolts) {
        const ang = Math.atan2(b.vy, b.vx);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.fillStyle = b.color || '#38bdf8';
        ctx.globalAlpha = 0.35;
        ctx.fillRect(-16, -5, 24, 10);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-8, -2, 16, 4);
        ctx.restore();
      }
    }

    // Naves vista de cima (Top-Down)
    const myUuid = st.telemetry?.uuid;
    if (snap && Array.isArray(snap.ships)) {
      for (const s of snap.ships) {
        drawTopDownShip(s, s.uuid === myUuid);
      }
    }

    // Partículas de explosão/escudo
    const alive = [];
    for (const p of st.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) continue;
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      alive.push(p);
    }
    ctx.globalAlpha = 1;
    st.particles = alive;
    ctx.restore();
  }
  requestAnimationFrame(renderLoop);

  // API pública para debug / testes automatizados
  window.__SPACEBOUND_BATTLE__ = {
    getState: () => ({
      wsOpen: st.wsOpen,
      telemetry: st.telemetry,
      targets: st.targets,
      alert: st.alert,
      inBattle: Boolean(st.battle && !st.battle.result),
      battleMode: st.battle?.mode || null,
      isPoliceAi: Boolean(st.battle?.isPoliceAi),
      result: st.battle?.result || null,
    }),
    openAttackPanel: () => { if (!$('sb-attack-modal').classList.contains('visible')) $('sb-btn-attack-panel').click(); },
    initiateAttack: (uuid, mode) => initiateAttack(uuid, mode),
    teleportDefend: () => $('sb-btn-teleport-defend').click(),
    triggerCrimeTest: (stars = 5) => callWasm('starbound_police_add_crime', ['number'], [stars]),
    triggerPoliceArrestTest: () => {
      if (st.battle && st.battle.isPoliceAi && st.policeAi && !st.battle.result) {
        st.policeAi.me.hull = 0;
        return;
      }
      callWasm('starbound_police_on_arrest');
    },
    setTestFire: (enabled, moveX = 0, moveY = 0, aimAngle = 0) => {
      st.touchFire = Boolean(enabled);
      st.touchJoy.dx = moveX;
      st.touchJoy.dy = moveY;
      if (enabled) {
        st.mouseCanvas.active = false;
      }
    },
    closeResult: () => $('sb-result-close').click(),
  };

  if (isLocalHostname()) {
    connectWs();
  }
})();
