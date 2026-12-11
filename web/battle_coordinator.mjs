/**
 * SpaceBound Battle Coordinator (Autoritativo em Tempo Real)
 * - Detecta encontros de Batalha Galáctica (mesma rota de viagem) e Batalha Planetária (mesmo planeta)
 *   entre jogadores que NÃO são amigos (grupos/party distintos) e possuem naves ativas.
 * - Gerencia Painel de Ataque, Alerta de Defesa com Contagem Regressiva (15s) e Teleporte Direto à Nave.
 * - Simula a Arena de Batalha Espacial 2D Vista de Cima (Top-Down) a 30 Hz com Canhão de Plasma, Escudo e Casco.
 * - Ao destruir uma nave, declara vitória (+250 Pixels) e derrota (nave destruída -> SpawnPlanet -> Seguro de Naves).
 */

import net from 'node:net';

const BATTLE_PORT = Number(process.env.STARBOUND_BATTLE_PORT || 21028);
const ARENA_W = 1400;
const ARENA_H = 850;
const COUNTDOWN_SECONDS = 15;
const TICK_HZ = 30;
const DT = 1 / TICK_HZ;
const REWARD_PIXELS = 250;

const sessions = new Map(); // sock -> session
const sessionsByUuid = new Map(); // uuid -> session
const battles = new Map(); // battleId -> battle
let nextBattleId = 1;

function sendJson(sock, obj) {
  if (!sock || sock.destroyed) return;
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const hdr = Buffer.allocUnsafe(4);
  hdr.writeUInt32BE(payload.length, 0);
  try {
    sock.write(hdr);
    sock.write(payload);
  } catch {}
}

function areFriends(a, b) {
  return Boolean(a.teamUuid && b.teamUuid && a.teamUuid === b.teamUuid);
}

function computeEncounterMode(a, b) {
  if (!a || !b || a.uuid === b.uuid) return null;
  if (!a.hasShip || a.shipDestroyed || !b.hasShip || b.shipDestroyed) return null;
  if (areFriends(a, b)) return null;
  if (a.battleId || b.battleId) return null;

  // 1. Batalha Galáctica: jogadores não-amigos em rota de viagem (voando) no mesmo sistema ou cruzando rota galáctica
  const sameSystem = Boolean(a.systemCoord && b.systemCoord && a.systemCoord === b.systemCoord);
  if ((a.flying || b.flying) && (sameSystem || (a.flying && b.flying))) {
    return {
      mode: 'GALACTICA',
      modeLabel: 'Batalha Galáctica (Rota de Viagem)',
      locationLabel: a.systemCoord ? `Rota do Sistema [${a.systemCoord}]` : 'Rota Interestelar',
    };
  }

  // 2. Batalha Planetária: jogadores não-amigos orbitando ou sobre o mesmo planeta
  const sameOrbit = Boolean(a.shipCoord && b.shipCoord && a.shipCoord === b.shipCoord);
  const samePlanetWorld = Boolean(
    a.worldId && b.worldId && a.worldId.startsWith('CelestialWorld:') && a.worldId === b.worldId
  );
  if (sameOrbit || samePlanetWorld) {
    return {
      mode: 'PLANETARIA',
      modeLabel: 'Batalha Planetária (Mesmo Planeta)',
      locationLabel: a.shipCoord ? `Órbita ${a.shipCoord}` : 'Órbita Planetária',
    };
  }

  return null;
}

function getTargetsFor(sess) {
  const list = [];
  for (const other of sessionsByUuid.values()) {
    const enc = computeEncounterMode(sess, other);
    if (enc) {
      list.push({
        uuid: other.uuid,
        name: other.name || 'Piloto',
        mode: enc.mode,
        modeLabel: enc.modeLabel,
        locationLabel: enc.locationLabel,
        flying: Boolean(other.flying),
        onOwnShip: Boolean(other.onOwnShip),
      });
    }
  }
  return list;
}

function broadcastNearbyTargets() {
  for (const sess of sessionsByUuid.values()) {
    if (sess.battleId) continue;
    const targets = getTargetsFor(sess);
    const sig = JSON.stringify(targets);
    if (sig !== sess._lastTargetsSig) {
      sess._lastTargetsSig = sig;
      sendJson(sess.sock, { type: 'nearby_targets', targets });
    }
  }
}

function startFighting(battle) {
  if (battle.state !== 'COUNTDOWN') return;
  battle.state = 'FIGHTING';
  battle.fightStartedAt = Date.now();
  battle.timeLeft = 180; // 3 minutos máx.
  battle.bolts = [];
  battle.nextBoltId = 1;

  const att = sessionsByUuid.get(battle.attackerUuid);
  const def = sessionsByUuid.get(battle.defenderUuid);

  battle.ships = {
    [battle.attackerUuid]: {
      uuid: battle.attackerUuid,
      name: att?.name || 'Atacante',
      color: '#38bdf8',
      x: 240,
      y: ARENA_H / 2,
      vx: 0,
      vy: 0,
      angle: 0,
      hull: 100,
      maxHull: 100,
      shield: 50,
      maxShield: 50,
      shieldDelay: 0,
      fireCd: 0,
      boostEnergy: 100,
      input: { moveX: 0, moveY: 0, aimAngle: 0, hasAim: false, fire: false, boost: false },
    },
    [battle.defenderUuid]: {
      uuid: battle.defenderUuid,
      name: def?.name || 'Defensor',
      color: '#fb923c',
      x: ARENA_W - 240,
      y: ARENA_H / 2,
      vx: 0,
      vy: 0,
      angle: Math.PI,
      hull: 100,
      maxHull: 100,
      shield: 50,
      maxShield: 50,
      shieldDelay: 0,
      fireCd: 0,
      boostEnergy: 100,
      input: { moveX: 0, moveY: 0, aimAngle: Math.PI, hasAim: false, fire: false, boost: false },
    },
  };

  console.log(`[SpaceBound Battle #${battle.id}] INICIADA (${battle.mode}): ${att?.name} vs ${def?.name}`);
  const startMsg = {
    type: 'battle_start',
    battleId: battle.id,
    mode: battle.mode,
    arenaW: ARENA_W,
    arenaH: ARENA_H,
    attackerUuid: battle.attackerUuid,
    defenderUuid: battle.defenderUuid,
  };
  if (att) sendJson(att.sock, startMsg);
  if (def) sendJson(def.sock, startMsg);
}

function finishBattle(battle, winnerUuid, loserUuid, reason) {
  if (!battle || battle.state === 'ENDED') return;
  battle.state = 'ENDED';
  battles.delete(battle.id);

  const winSess = sessionsByUuid.get(winnerUuid);
  const loseSess = sessionsByUuid.get(loserUuid);
  if (winSess) {
    winSess.battleId = null;
    winSess._lastTargetsSig = '';
    sendJson(winSess.sock, {
      type: 'battle_result',
      battleId: battle.id,
      mode: battle.mode,
      victory: true,
      opponentName: loseSess?.name || 'Inimigo',
      rewardPixels: REWARD_PIXELS,
      reason: reason || 'Nave inimiga destruída!',
    });
  }
  if (loseSess) {
    loseSess.battleId = null;
    loseSess.shipDestroyed = true;
    loseSess.hasShip = false;
    loseSess._lastTargetsSig = '';
    sendJson(loseSess.sock, {
      type: 'battle_result',
      battleId: battle.id,
      mode: battle.mode,
      victory: false,
      shipDestroyed: true,
      opponentName: winSess?.name || 'Inimigo',
      reason: reason || 'Sua nave foi destruída em combate!',
    });
  }
  console.log(`[SpaceBound Battle #${battle.id}] FINALIZADA: vencedor=${winSess?.name || winnerUuid} perdedor=${loseSess?.name || loserUuid}`);
  broadcastNearbyTargets();
}

function stepBattle(battle) {
  if (battle.state === 'COUNTDOWN') {
    const elapsed = Math.floor((Date.now() - battle.createdAt) / 1000);
    const rem = Math.max(0, COUNTDOWN_SECONDS - elapsed);
    if (rem !== battle.lastCountdownSent) {
      battle.lastCountdownSent = rem;
      const att = sessionsByUuid.get(battle.attackerUuid);
      const def = sessionsByUuid.get(battle.defenderUuid);
      const msg = {
        type: 'battle_countdown',
        battleId: battle.id,
        secondsLeft: rem,
        ready: battle.ready,
      };
      if (att) sendJson(att.sock, msg);
      if (def) sendJson(def.sock, msg);
    }
    if (rem <= 0 || (battle.ready[battle.attackerUuid] && battle.ready[battle.defenderUuid])) {
      startFighting(battle);
    }
    return;
  }

  if (battle.state !== 'FIGHTING') return;

  battle.timeLeft = Math.max(0, battle.timeLeft - DT);
  const events = [];
  const shipList = Object.values(battle.ships);

  // Atualiza física e tiro de Canhão de Plasma das naves
  for (const s of shipList) {
    const inp = s.input || {};
    let mx = Number(inp.moveX) || 0;
    let my = Number(inp.moveY) || 0;
    const mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; }

    const boosting = Boolean(inp.boost) && s.boostEnergy > 5 && mag > 0.1;
    if (boosting) s.boostEnergy = Math.max(0, s.boostEnergy - 38 * DT);
    else s.boostEnergy = Math.min(100, s.boostEnergy + 18 * DT);

    const accel = boosting ? 980 : 620;
    const maxSpeed = boosting ? 450 : 300;
    s.vx += mx * accel * DT;
    s.vy += my * accel * DT;
    // Arrasto espacial suave
    const drag = Math.pow(0.22, DT);
    s.vx *= drag;
    s.vy *= drag;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp > maxSpeed) {
      s.vx = (s.vx / sp) * maxSpeed;
      s.vy = (s.vy / sp) * maxSpeed;
    }

    s.x += s.vx * DT;
    s.y += s.vy * DT;

    // Limites da arena com campo de força
    const pad = 34;
    if (s.x < pad) { s.x = pad; s.vx = Math.abs(s.vx) * 0.4; }
    if (s.x > ARENA_W - pad) { s.x = ARENA_W - pad; s.vx = -Math.abs(s.vx) * 0.4; }
    if (s.y < pad) { s.y = pad; s.vy = Math.abs(s.vy) * 0.4; }
    if (s.y > ARENA_H - pad) { s.y = ARENA_H - pad; s.vy = -Math.abs(s.vy) * 0.4; }

    // Orientação da nave (mira explícita ou direção de movimento)
    if (inp.hasAim && Number.isFinite(inp.aimAngle)) {
      s.angle = inp.aimAngle;
    } else if (mag > 0.15) {
      s.angle = Math.atan2(my, mx);
    }

    // Regeneração de escudo após 3.5s sem dano
    s.shieldDelay = Math.max(0, s.shieldDelay - DT);
    if (s.shieldDelay <= 0 && s.shield < s.maxShield) {
      s.shield = Math.min(s.maxShield, s.shield + 8 * DT);
    }

    // Canhão de Plasma
    s.fireCd = Math.max(0, s.fireCd - DT);
    if (inp.fire && s.fireCd <= 0) {
      s.fireCd = 0.24;
      const bSpeed = 720;
      const cos = Math.cos(s.angle);
      const sin = Math.sin(s.angle);
      battle.bolts.push({
        id: battle.nextBoltId++,
        owner: s.uuid,
        color: s.color,
        x: s.x + cos * 30,
        y: s.y + sin * 30,
        vx: cos * bSpeed + s.vx * 0.25,
        vy: sin * bSpeed + s.vy * 0.25,
        life: 1.65,
      });
    }
  }

  // Atualiza projéteis de plasma e colisões
  const survivingBolts = [];
  for (const b of battle.bolts) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.life -= DT;
    if (b.life <= 0 || b.x < 0 || b.x > ARENA_W || b.y < 0 || b.y > ARENA_H) continue;

    let hit = false;
    for (const s of shipList) {
      if (s.uuid === b.owner) continue;
      const d = Math.hypot(s.x - b.x, s.y - b.y);
      if (d <= 28) {
        hit = true;
        s.shieldDelay = 3.5;
        let dmg = 14;
        if (s.shield > 0) {
          const absorbed = Math.min(s.shield, dmg);
          s.shield -= absorbed;
          dmg -= absorbed;
          events.push({ type: 'shield_hit', x: b.x, y: b.y, target: s.uuid });
        }
        if (dmg > 0) {
          s.hull = Math.max(0, s.hull - dmg);
          events.push({ type: 'hull_hit', x: b.x, y: b.y, target: s.uuid });
        }
        break;
      }
    }
    if (!hit) survivingBolts.push(b);
  }
  battle.bolts = survivingBolts;

  // Checa destruição de nave ou fim de tempo
  const sAtt = battle.ships[battle.attackerUuid];
  const sDef = battle.ships[battle.defenderUuid];

  const snap = {
    type: 'battle_state',
    battleId: battle.id,
    timeLeft: Math.ceil(battle.timeLeft),
    ships: shipList.map((s) => ({
      uuid: s.uuid,
      name: s.name,
      color: s.color,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      vx: Math.round(s.vx),
      vy: Math.round(s.vy),
      angle: Math.round(s.angle * 1000) / 1000,
      hull: Math.round(s.hull),
      maxHull: s.maxHull,
      shield: Math.round(s.shield),
      maxShield: s.maxShield,
      boostEnergy: Math.round(s.boostEnergy),
      thrusting: Math.hypot(s.input?.moveX || 0, s.input?.moveY || 0) > 0.15,
    })),
    bolts: battle.bolts.map((b) => ({
      x: Math.round(b.x),
      y: Math.round(b.y),
      vx: Math.round(b.vx),
      vy: Math.round(b.vy),
      color: b.color,
    })),
    events,
  };

  const attSess = sessionsByUuid.get(battle.attackerUuid);
  const defSess = sessionsByUuid.get(battle.defenderUuid);
  if (attSess) sendJson(attSess.sock, snap);
  if (defSess) sendJson(defSess.sock, snap);

  if (sAtt.hull <= 0) {
    finishBattle(battle, battle.defenderUuid, battle.attackerUuid, 'Nave atacante destruída pelo Canhão de Plasma!');
  } else if (sDef.hull <= 0) {
    finishBattle(battle, battle.attackerUuid, battle.defenderUuid, 'Nave defensora destruída pelo Canhão de Plasma!');
  } else if (battle.timeLeft <= 0) {
    const attScore = sAtt.hull + sAtt.shield;
    const defScore = sDef.hull + sDef.shield;
    if (attScore >= defScore) finishBattle(battle, battle.attackerUuid, battle.defenderUuid, 'Tempo esgotado — atacante venceu por integridade de casco!');
    else finishBattle(battle, battle.defenderUuid, battle.attackerUuid, 'Tempo esgotado — defensor venceu por integridade de casco!');
  }
}

function handleMessage(sess, msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'telemetry') {
    const uuid = String(msg.uuid || '');
    if (!uuid) return;
    if (sess.uuid && sess.uuid !== uuid) {
      if (sessionsByUuid.get(sess.uuid) === sess) sessionsByUuid.delete(sess.uuid);
    }
    sess.uuid = uuid;
    sess.name = String(msg.name || 'Piloto');
    sess.hasShip = Boolean(msg.hasShip);
    sess.shipDestroyed = Boolean(msg.shipDestroyed);
    sess.pilotLicense = Boolean(msg.pilotLicense);
    sess.worldId = String(msg.worldId || '');
    sess.onOwnShip = Boolean(msg.onOwnShip);
    sess.shipCoord = String(msg.shipCoord || '');
    sess.systemCoord = String(msg.systemCoord || '');
    sess.flying = Boolean(msg.flying);
    sess.teamUuid = String(msg.teamUuid || '');
    sessionsByUuid.set(uuid, sess);
    broadcastNearbyTargets();
    return;
  }

  if (msg.type === 'initiate_attack') {
    const targetUuid = String(msg.targetUuid || '');
    const target = sessionsByUuid.get(targetUuid);
    if (!sess.uuid || !target) {
      sendJson(sess.sock, { type: 'attack_error', error: 'Alvo não encontrado ou desconectado.' });
      return;
    }
    const enc = computeEncounterMode(sess, target);
    if (!enc) {
      sendJson(sess.sock, { type: 'attack_error', error: 'Ataque indisponível: o alvo é amigo, não possui nave ativa ou já está em batalha.' });
      return;
    }

    const battleId = nextBattleId++;
    const battle = {
      id: battleId,
      mode: enc.mode,
      modeLabel: enc.modeLabel,
      locationLabel: enc.locationLabel,
      attackerUuid: sess.uuid,
      defenderUuid: target.uuid,
      state: 'COUNTDOWN',
      createdAt: Date.now(),
      lastCountdownSent: COUNTDOWN_SECONDS,
      ready: { [sess.uuid]: false, [target.uuid]: false },
      ships: {},
      bolts: [],
    };
    battles.set(battleId, battle);
    sess.battleId = battleId;
    target.battleId = battleId;

    console.log(`[SpaceBound Battle #${battleId}] ALERTA (${enc.mode}): ${sess.name} atacou ${target.name} (${enc.locationLabel})`);

    sendJson(sess.sock, {
      type: 'battle_alert',
      battleId,
      role: 'attacker',
      mode: enc.mode,
      modeLabel: enc.modeLabel,
      locationLabel: enc.locationLabel,
      opponentName: target.name,
      secondsLeft: COUNTDOWN_SECONDS,
    });
    sendJson(target.sock, {
      type: 'battle_alert',
      battleId,
      role: 'defender',
      mode: enc.mode,
      modeLabel: enc.modeLabel,
      locationLabel: enc.locationLabel,
      opponentName: sess.name,
      secondsLeft: COUNTDOWN_SECONDS,
    });
    return;
  }

  if (msg.type === 'teleport_ready') {
    const battle = battles.get(Number(msg.battleId));
    if (!battle || !sess.uuid) return;
    if (battle.attackerUuid !== sess.uuid && battle.defenderUuid !== sess.uuid) return;
    battle.ready[sess.uuid] = true;
    const att = sessionsByUuid.get(battle.attackerUuid);
    const def = sessionsByUuid.get(battle.defenderUuid);
    const updateMsg = {
      type: 'battle_countdown',
      battleId: battle.id,
      secondsLeft: battle.lastCountdownSent,
      ready: battle.ready,
    };
    if (att) sendJson(att.sock, updateMsg);
    if (def) sendJson(def.sock, updateMsg);
    if (battle.ready[battle.attackerUuid] && battle.ready[battle.defenderUuid]) {
      startFighting(battle);
    }
    return;
  }

  if (msg.type === 'battle_input') {
    const battle = battles.get(Number(msg.battleId));
    if (!battle || battle.state !== 'FIGHTING' || !sess.uuid) return;
    const ship = battle.ships[sess.uuid];
    if (!ship) return;
    ship.input = {
      moveX: Number(msg.moveX) || 0,
      moveY: Number(msg.moveY) || 0,
      aimAngle: Number(msg.aimAngle) || 0,
      hasAim: Boolean(msg.hasAim),
      fire: Boolean(msg.fire),
      boost: Boolean(msg.boost),
    };
  }
}

export function startBattleCoordinator() {
  const server = net.createServer((sock) => {
    sock.setNoDelay(true);
    const sess = {
      sock,
      uuid: '',
      name: '',
      hasShip: false,
      shipDestroyed: false,
      worldId: '',
      onOwnShip: false,
      shipCoord: '',
      systemCoord: '',
      flying: false,
      teamUuid: '',
      battleId: null,
      _lastTargetsSig: '',
    };
    sessions.set(sock, sess);

    let rxBuf = Buffer.alloc(0);
    sock.on('data', (chunk) => {
      rxBuf = rxBuf.length === 0 ? chunk : Buffer.concat([rxBuf, chunk]);
      while (rxBuf.length >= 4) {
        const frameLen = rxBuf.readUInt32BE(0);
        if (frameLen > 1024 * 1024) {
          sock.destroy();
          return;
        }
        if (rxBuf.length < 4 + frameLen) break;
        const raw = rxBuf.subarray(4, 4 + frameLen).toString('utf8');
        rxBuf = rxBuf.subarray(4 + frameLen);
        try {
          handleMessage(sess, JSON.parse(raw));
        } catch {}
      }
    });

    const cleanup = () => {
      sessions.delete(sock);
      if (sess.uuid && sessionsByUuid.get(sess.uuid) === sess) {
        sessionsByUuid.delete(sess.uuid);
      }
      if (sess.battleId && battles.has(sess.battleId)) {
        const b = battles.get(sess.battleId);
        const winner = b.attackerUuid === sess.uuid ? b.defenderUuid : b.attackerUuid;
        finishBattle(b, winner, sess.uuid, 'Adversário desconectou durante a batalha!');
      }
      broadcastNearbyTargets();
    };
    sock.on('close', cleanup);
    sock.on('error', cleanup);
  });

  server.listen(BATTLE_PORT, '127.0.0.1', () => {
    console.log(`[SpaceBound Battle] Coordenador de Batalhas Galácticas/Planetárias ativo em 127.0.0.1:${BATTLE_PORT}`);
  });

  setInterval(() => {
    for (const battle of battles.values()) {
      stepBattle(battle);
    }
  }, Math.round(1000 / TICK_HZ));

  return {
    getStats() {
      return {
        battlePlayers: sessionsByUuid.size,
        activeBattles: battles.size,
      };
    },
  };
}
