/**
 * SpaceBound — Cliente Nativo Supabase Realtime (Zero Dependências Externas / 100% COEP-Safe)
 *
 * - Conecta diretamente ao Phoenix WebSocket do Supabase Realtime
 *   (wss://<project>.supabase.co/realtime/v1/websocket?apikey=...&vsn=1.0.0)
 * - Suporta Broadcast e Presence sem depender de CDN de terceiros (compatível com COEP require-corp no iOS/Android).
 * - Fornece duas camadas multiplayer:
 *   1) Túnel Binário para o UniverseServer (openGameTunnel) -> ponte com web/starbound_server_host.mjs
 *   2) Coordenador Serverless de Encontros (Batalha Galáctica / Planetária) e Arena 2D Top-Down via Presence + Broadcast!
 */
(function () {
  'use strict';

  const RAW_CHUNK_BYTES = 120 * 1024; // 120 KB raw (~160 KB base64), abaixo do limite de 250 KB do Supabase Realtime
  const BATCH_MAX_RAW_BYTES = 72 * 1024;
  const BATCH_INTERVAL_MS = 33; // Máx ~30 broadcasts/s (fica bem abaixo do limite de 100 msg/s do Supabase Realtime)
  const BATCH_MICRO_COALESCE_MS = 4; // 4ms de micro-agrupamento quando ocioso (latência instantânea ao apertar E)
  const BATCH_MAX_FRAMES = 96;

  function bytesToBase64(bytes) {
    let bin = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function randomId(prefix) {
    const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    return `${prefix}_${rand}`;
  }

  // =========================================================================
  // Cliente Phoenix WebSocket para Supabase Realtime
  // =========================================================================
  class SupabaseRealtimeClient {
    constructor(supabaseUrl, anonKey) {
      this.supabaseUrl = String(supabaseUrl || '').replace(/\/+$/, '');
      this.anonKey = String(anonKey || '');
      this.ws = null;
      this.connected = false;
      this.refCounter = 1;
      this.channels = new Map(); // topic -> channelObj
      this.heartbeatTimer = null;
      this.reconnectTimer = null;
      this.reconnectDelay = 1200;
      this.destroyed = false;
    }

    get wsUrl() {
      const wsBase = this.supabaseUrl.replace(/^http/i, 'ws');
      return `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(this.anonKey)}&vsn=1.0.0`;
    }

    nextRef() {
      return String(this.refCounter++);
    }

    connect() {
      if (this.destroyed || !this.supabaseUrl || !this.anonKey) return;
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      try {
        this.ws = new WebSocket(this.wsUrl);
      } catch {
        this._scheduleReconnect();
        return;
      }

      this.ws.onopen = () => {
        this.connected = true;
        this.reconnectDelay = 1200;
        this._startHeartbeat();
        for (const ch of this.channels.values()) {
          this._sendJoin(ch);
        }
      };

      this.ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const ch = this.channels.get(msg.topic);
        if (!ch) return;

        if (msg.event === 'phx_reply') {
          if (msg.ref === ch.joinRef && msg.payload && msg.payload.status === 'ok') {
            ch.joined = true;
            if (ch.pendingTrack) {
              this._sendPresenceTrack(ch, ch.pendingTrack);
            }
            while (ch.pendingBroadcasts.length) {
              const item = ch.pendingBroadcasts.shift();
              this._sendBroadcast(ch, item.event, item.payload);
            }
            for (const fn of ch.onJoinListeners) {
              try { fn(); } catch {}
            }
          } else if (msg.payload && msg.payload.status === 'error') {
            const reason = String(msg.payload.response?.reason || '');
            if (reason.includes('unmatched topic')) {
              ch.joined = false;
              if (!ch.rejoinTimer) {
                ch.rejoinTimer = setTimeout(() => {
                  ch.rejoinTimer = null;
                  if (this.connected && this.channels.has(ch.topic) && !ch.joined) {
                    this._sendJoin(ch);
                  }
                }, 3000);
              }
            }
          }
          return;
        }

        if (msg.event === 'phx_close' || msg.event === 'phx_error') {
          ch.joined = false;
          if (!ch.rejoinTimer && this.connected && this.channels.has(ch.topic)) {
            ch.rejoinTimer = setTimeout(() => {
              ch.rejoinTimer = null;
              if (this.connected && this.channels.has(ch.topic) && !ch.joined) {
                this._sendJoin(ch);
              }
            }, 3500);
          }
          return;
        }

        if (msg.event === 'broadcast' && msg.payload) {
          const evName = msg.payload.event;
          const data = msg.payload.payload;
          const handlers = ch.broadcastListeners.get(evName);
          if (handlers) {
            for (const fn of handlers) {
              try { fn(data); } catch {}
            }
          }
          const anyHandlers = ch.broadcastListeners.get('*');
          if (anyHandlers) {
            for (const fn of anyHandlers) {
              try { fn(evName, data); } catch {}
            }
          }
          return;
        }

        if (msg.event === 'presence_state' && msg.payload) {
          ch.presenceState = { ...msg.payload };
          for (const fn of ch.presenceListeners) {
            try { fn(ch.presenceState); } catch {}
          }
          return;
        }

        if (msg.event === 'presence_diff' && msg.payload) {
          const joins = msg.payload.joins || {};
          const leaves = msg.payload.leaves || {};
          for (const [k, v] of Object.entries(leaves)) {
            if (!ch.presenceState[k]) continue;
            const leaveRefs = new Set((v.metas || []).map((m) => m.phx_ref));
            const remaining = (ch.presenceState[k].metas || []).filter((m) => !leaveRefs.has(m.phx_ref));
            if (remaining.length) ch.presenceState[k] = { metas: remaining };
            else delete ch.presenceState[k];
          }
          for (const [k, v] of Object.entries(joins)) {
            const prev = ch.presenceState[k]?.metas || [];
            ch.presenceState[k] = { metas: [...prev, ...(v.metas || [])] };
          }
          for (const fn of ch.presenceListeners) {
            try { fn(ch.presenceState); } catch {}
          }
        }
      };

      this.ws.onclose = () => {
        this.connected = false;
        this._stopHeartbeat();
        for (const ch of this.channels.values()) ch.joined = false;
        this._scheduleReconnect();
      };

      this.ws.onerror = () => {};
    }

    _startHeartbeat() {
      this._stopHeartbeat();
      this.heartbeatTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this._rawSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: this.nextRef() });
        }
      }, 25000);
    }

    _stopHeartbeat() {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    }

    _scheduleReconnect() {
      if (this.destroyed || this.reconnectTimer) return;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.reconnectDelay = Math.min(10000, this.reconnectDelay * 1.4);
        this.connect();
      }, this.reconnectDelay);
    }

    _rawSend(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
        return true;
      }
      return false;
    }

    _sendJoin(ch) {
      ch.joinRef = this.nextRef();
      this._rawSend({
        topic: ch.topic,
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { ack: false, self: Boolean(ch.opts.self) },
            presence: { key: ch.opts.presenceKey || '' },
          },
        },
        ref: ch.joinRef,
      });
    }

    _sendBroadcast(ch, event, payload) {
      return this._rawSend({
        topic: ch.topic,
        event: 'broadcast',
        payload: { type: 'broadcast', event, payload },
        ref: this.nextRef(),
      });
    }

    _sendPresenceTrack(ch, state) {
      return this._rawSend({
        topic: ch.topic,
        event: 'presence',
        payload: { type: 'presence', event: 'track', payload: state },
        ref: this.nextRef(),
      });
    }

    channel(name, opts = {}) {
      const topic = name.startsWith('realtime:') ? name : `realtime:${name}`;
      let ch = this.channels.get(topic);
      if (ch) return ch.api;

      ch = {
        topic,
        opts,
        joinRef: null,
        joined: false,
        presenceState: {},
        pendingTrack: null,
        pendingBroadcasts: [],
        broadcastListeners: new Map(),
        presenceListeners: new Set(),
        onJoinListeners: new Set(),
        api: null,
      };

      const selfClient = this;
      ch.api = {
        onBroadcast(evName, fn) {
          if (!ch.broadcastListeners.has(evName)) ch.broadcastListeners.set(evName, new Set());
          ch.broadcastListeners.get(evName).add(fn);
          return ch.api;
        },
        onPresence(fn) {
          ch.presenceListeners.add(fn);
          return ch.api;
        },
        onJoin(fn) {
          ch.onJoinListeners.add(fn);
          if (ch.joined) {
            try { fn(); } catch {}
          }
          return ch.api;
        },
        subscribe() {
          selfClient.connect();
          if (selfClient.connected && !ch.joined) {
            selfClient._sendJoin(ch);
          }
          return ch.api;
        },
        send(event, payload) {
          if (ch.joined && selfClient.connected) {
            selfClient._sendBroadcast(ch, event, payload);
          } else {
            if (ch.pendingBroadcasts.length > 128) ch.pendingBroadcasts.shift();
            ch.pendingBroadcasts.push({ event, payload });
          }
        },
        track(state) {
          ch.pendingTrack = state;
          if (ch.joined && selfClient.connected) {
            selfClient._sendPresenceTrack(ch, state);
          }
        },
        getPresence() {
          return ch.presenceState;
        },
        unsubscribe() {
          if (ch.joined && selfClient.connected) {
            selfClient._rawSend({ topic: ch.topic, event: 'phx_leave', payload: {}, ref: selfClient.nextRef() });
          }
          selfClient.channels.delete(topic);
        },
      };

      this.channels.set(topic, ch);
      return ch.api;
    }
  }

  // =========================================================================
  // Túnel Binário Multiplayer sobre Supabase Realtime (compatível com WebSocket API)
  // =========================================================================
  function createSupabaseGameSocket(client) {
    const sid = randomId('sb');
    const lobby = client.channel('spacebound-net-lobby');
    const dataCh = client.channel(`spacebound-net-${sid}`);

    let txSeq = 0;
    let txQueue = [];
    let txQueueBytes = 0;
    let txTimer = null;
    let lastFlushAt = 0;
    let rxNextSeq = 1;
    const rxPending = new Map();
    let rxStallTimer = null;
    const rxBuffers = new Map(); // seq -> { parts, count, total }

    function flushBatch() {
      if (txTimer) {
        clearTimeout(txTimer);
        txTimer = null;
      }
      if (!txQueue.length || fakeWs.readyState !== WebSocket.OPEN) return;
      const frames = txQueue.splice(0, txQueue.length);
      txQueueBytes = 0;
      lastFlushAt = Date.now();
      const q = ++txSeq;
      dataCh.send('c2s_b', { s: sid, q, f: frames.map(bytesToBase64) });
    }

    function deliverOrdered(seq, frames) {
      if (!frames || !frames.length || fakeWs.readyState === WebSocket.CLOSED) return;
      const emitAll = (list) => {
        if (typeof fakeWs.onmessage !== 'function') return;
        for (const u8 of list) {
          if (u8 && u8.byteLength) fakeWs.onmessage({ data: u8.buffer });
        }
      };
      const q = Number(seq) || 0;
      if (q <= 0) {
        emitAll(frames);
        return;
      }
      if (q < rxNextSeq) return;
      if (q === rxNextSeq) {
        emitAll(frames);
        rxNextSeq++;
        while (rxPending.has(rxNextSeq)) {
          const nextList = rxPending.get(rxNextSeq);
          rxPending.delete(rxNextSeq);
          emitAll(nextList);
          rxNextSeq++;
        }
        if (!rxPending.size && rxStallTimer) {
          clearTimeout(rxStallTimer);
          rxStallTimer = null;
        }
        return;
      }
      rxPending.set(q, frames);
      if (!rxStallTimer) {
        rxStallTimer = setTimeout(() => {
          rxStallTimer = null;
          if (fakeWs.readyState === WebSocket.CLOSED || !rxPending.size) return;
          const keys = Array.from(rxPending.keys()).sort((a, b) => a - b);
          for (const k of keys) {
            const list = rxPending.get(k);
            rxPending.delete(k);
            emitAll(list);
            rxNextSeq = Math.max(rxNextSeq, k + 1);
          }
        }, 1500);
      }
    }

    const fakeWs = {
      readyState: WebSocket.CONNECTING,
      binaryType: 'arraybuffer',
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send(data) {
        if (fakeWs.readyState !== WebSocket.OPEN) return;
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        if (!bytes.length) return;
        if (bytes.length > BATCH_MAX_RAW_BYTES) {
          flushBatch();
          const totalChunks = Math.max(1, Math.ceil(bytes.length / RAW_CHUNK_BYTES));
          const q = ++txSeq;
          lastFlushAt = Date.now();
          for (let i = 0; i < totalChunks; i++) {
            const slice = bytes.subarray(i * RAW_CHUNK_BYTES, Math.min((i + 1) * RAW_CHUNK_BYTES, bytes.length));
            dataCh.send('c2s', { s: sid, q, i, n: totalChunks, d: bytesToBase64(slice) });
          }
          return;
        }
        if (txQueue.length > 0 && (txQueueBytes + bytes.length > BATCH_MAX_RAW_BYTES || txQueue.length >= BATCH_MAX_FRAMES)) {
          flushBatch();
        }
        txQueue.push(bytes);
        txQueueBytes += bytes.length;
        if (!txTimer) {
          const elapsed = Date.now() - lastFlushAt;
          const delay = elapsed >= BATCH_INTERVAL_MS ? BATCH_MICRO_COALESCE_MS : Math.max(BATCH_MICRO_COALESCE_MS, BATCH_INTERVAL_MS - elapsed);
          txTimer = setTimeout(flushBatch, delay);
        }
      },
      close() {
        if (fakeWs.readyState === WebSocket.CLOSED) return;
        try { flushBatch(); } catch {}
        fakeWs.readyState = WebSocket.CLOSED;
        clearTimeout(connectTimeout);
        clearTimeout(retryConnectTimer);
        if (txTimer) { clearTimeout(txTimer); txTimer = null; }
        if (rxStallTimer) { clearTimeout(rxStallTimer); rxStallTimer = null; }
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('beforeunload', onPageHide);
        try {
          dataCh.send('c2s_close', { s: sid });
        } catch {}
        setTimeout(() => {
          try { dataCh.unsubscribe(); } catch {}
        }, 150);
      },
    };

    const onPageHide = () => {
      try {
        if (fakeWs.readyState !== WebSocket.CLOSED) {
          dataCh.send('c2s_close', { s: sid });
        }
      } catch {}
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);

    const handleClose = (reason) => {
      if (fakeWs.readyState === WebSocket.CLOSED) return;
      fakeWs.readyState = WebSocket.CLOSED;
      clearTimeout(connectTimeout);
      clearTimeout(retryConnectTimer);
      if (txTimer) { clearTimeout(txTimer); txTimer = null; }
      if (rxStallTimer) { clearTimeout(rxStallTimer); rxStallTimer = null; }
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      try { dataCh.unsubscribe(); } catch {}
      if (typeof fakeWs.onclose === 'function') fakeWs.onclose({ code: 1000, reason });
    };

    const markOpen = () => {
      if (fakeWs.readyState !== WebSocket.CONNECTING) return;
      clearTimeout(connectTimeout);
      clearTimeout(retryConnectTimer);
      fakeWs.readyState = WebSocket.OPEN;
      if (typeof fakeWs.onopen === 'function') fakeWs.onopen({});
    };

    dataCh.onBroadcast('s2c_ack', (msg) => {
      if (!msg || msg.s !== sid) return;
      markOpen();
    });

    dataCh.onBroadcast('s2c_b', (msg) => {
      if (!msg || msg.s !== sid || fakeWs.readyState === WebSocket.CLOSED || !Array.isArray(msg.f)) return;
      if (fakeWs.readyState === WebSocket.CONNECTING) markOpen();
      const frames = msg.f.map((b64) => base64ToBytes(b64 || ''));
      deliverOrdered(msg.q, frames);
    });

    dataCh.onBroadcast('s2c', (msg) => {
      if (!msg || msg.s !== sid || fakeWs.readyState === WebSocket.CLOSED) return;
      // Se o primeiro pacote s2c chegar junto ou antes do s2c_ack, promove a sessão para OPEN sem descartá-lo
      if (fakeWs.readyState === WebSocket.CONNECTING) markOpen();
      const { q, i, n, d } = msg;
      const chunkBytes = base64ToBytes(d || '');
      if (n <= 1) {
        deliverOrdered(q, [chunkBytes]);
        return;
      }
      let entry = rxBuffers.get(q);
      if (!entry) {
        entry = { parts: new Array(n), count: 0, total: n };
        rxBuffers.set(q, entry);
      }
      if (!entry.parts[i]) {
        entry.parts[i] = chunkBytes;
        entry.count++;
      }
      if (entry.count === entry.total) {
        rxBuffers.delete(q);
        let totalLen = 0;
        for (const p of entry.parts) totalLen += p.length;
        const merged = new Uint8Array(totalLen);
        let off = 0;
        for (const p of entry.parts) {
          merged.set(p, off);
          off += p.length;
        }
        deliverOrdered(q, [merged]);
      }
    });

    dataCh.onBroadcast('s2c_close', (msg) => {
      if (!msg || msg.s !== sid) return;
      handleClose('servidor encerrou sessão');
    });

    let retryConnectTimer = null;
    const connectTimeout = setTimeout(() => {
      if (fakeWs.readyState === WebSocket.CONNECTING) {
        handleClose('servidor dedicado offline no canal Supabase');
      }
    }, 15000);

    lobby.subscribe();
    dataCh.onJoin(() => {
      lobby.send('client_connect', { s: sid, ts: Date.now() });
      retryConnectTimer = setTimeout(() => {
        if (fakeWs.readyState === WebSocket.CONNECTING) {
          lobby.send('client_connect', { s: sid, ts: Date.now() });
        }
      }, 2500);
    });
    dataCh.subscribe();

    return fakeWs;
  }

  // =========================================================================
  // Coordenador Serverless de Batalha Galáctica / Planetária + Arena 2D via Supabase Realtime
  // =========================================================================
  function createSupabaseBattleTransport(client, onServerMsg) {
    const ARENA_W = 1400;
    const ARENA_H = 850;
    const COUNTDOWN_SECONDS = 15;
    const TICK_HZ = 30;
    const DT = 1 / TICK_HZ;
    const REWARD_PIXELS = 250;

    let myTelemetry = null;
    let presenceMap = new Map(); // uuid -> telemetry
    let lastTargetsSig = '';
    let activeBattle = null; // { id, role, mode, attackerUuid, defenderUuid, opponentName, ready, state, createdAt, lastCd, ships, bolts, timeLeft, nextBoltId, loopTimer }
    let battleCh = null;
    let lastPresenceTrackAt = 0;
    let lastTrackedSig = '';

    const galaxyCh = client.channel('spacebound-galaxy', { self: false });

    function areFriends(a, b) {
      return Boolean(a.teamUuid && b.teamUuid && a.teamUuid === b.teamUuid);
    }

    function computeEncounter(a, b) {
      if (!a || !b || a.uuid === b.uuid) return null;
      if (!a.hasShip || a.shipDestroyed || !b.hasShip || b.shipDestroyed) return null;
      if (areFriends(a, b)) return null;
      if (a.battleId || b.battleId) return null;

      const sameSystem = Boolean(a.systemCoord && b.systemCoord && a.systemCoord === b.systemCoord);
      if ((a.flying || b.flying) && (sameSystem || (a.flying && b.flying))) {
        return {
          mode: 'GALACTICA',
          modeLabel: 'Batalha Galáctica (Rota de Viagem)',
          locationLabel: a.systemCoord ? `Rota do Sistema [${a.systemCoord}]` : 'Rota Interestelar',
        };
      }

      const sameOrbit = Boolean(a.shipCoord && b.shipCoord && a.shipCoord === b.shipCoord);
      const samePlanet = Boolean(
        a.worldId && b.worldId && String(a.worldId).startsWith('CelestialWorld:') && a.worldId === b.worldId
      );
      if (sameOrbit || samePlanet) {
        return {
          mode: 'PLANETARIA',
          modeLabel: 'Batalha Planetária (Mesmo Planeta)',
          locationLabel: a.shipCoord ? `Órbita ${a.shipCoord}` : 'Órbita Planetária',
        };
      }
      return null;
    }

    function recomputeTargets() {
      if (!myTelemetry || !myTelemetry.uuid || activeBattle) return;
      const list = [];
      for (const other of presenceMap.values()) {
        const enc = computeEncounter(myTelemetry, other);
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
      const sig = JSON.stringify(list);
      if (sig !== lastTargetsSig) {
        lastTargetsSig = sig;
        onServerMsg({ type: 'nearby_targets', targets: list });
      }
    }

    function cleanupBattleChannel() {
      if (activeBattle && activeBattle.loopTimer) {
        clearInterval(activeBattle.loopTimer);
      }
      if (battleCh) {
        try { battleCh.unsubscribe(); } catch {}
        battleCh = null;
      }
      activeBattle = null;
      lastTargetsSig = '';
      if (myTelemetry) {
        galaxyCh.track({ ...myTelemetry, battleId: null });
      }
    }

    function joinBattleChannel(b) {
      if (battleCh) {
        try { battleCh.unsubscribe(); } catch {}
      }
      battleCh = client.channel(`spacebound-battle-${b.id}`, { self: false });

      if (b.role === 'attacker') {
        battleCh.onBroadcast('teleport_ready', (msg) => {
          if (!activeBattle || msg.battleId !== activeBattle.id) return;
          activeBattle.ready[msg.uuid] = true;
        });
        battleCh.onBroadcast('battle_input', (msg) => {
          if (!activeBattle || activeBattle.state !== 'FIGHTING' || !activeBattle.ships) return;
          const s = activeBattle.ships[msg.uuid];
          if (s) s.input = msg.input || {};
        });
      } else {
        battleCh.onBroadcast('battle_countdown', (msg) => onServerMsg({ type: 'battle_countdown', ...msg }));
        battleCh.onBroadcast('battle_start', (msg) => {
          if (activeBattle) activeBattle.state = 'FIGHTING';
          onServerMsg({ type: 'battle_start', ...msg });
        });
        battleCh.onBroadcast('battle_state', (msg) => onServerMsg({ type: 'battle_state', ...msg }));
        battleCh.onBroadcast('battle_result', (msg) => {
          const isWin = msg.winnerUuid === myTelemetry?.uuid;
          onServerMsg({
            type: 'battle_result',
            battleId: msg.battleId,
            mode: msg.mode,
            victory: isWin,
            shipDestroyed: !isWin,
            opponentName: activeBattle?.opponentName || 'Adversário',
            rewardPixels: isWin ? REWARD_PIXELS : 0,
            reason: msg.reason,
          });
          cleanupBattleChannel();
        });
      }

      battleCh.subscribe();
    }

    function startHostFight(b) {
      if (b.state !== 'COUNTDOWN') return;
      b.state = 'FIGHTING';
      b.timeLeft = 180;
      b.bolts = [];
      b.nextBoltId = 1;
      b.ships = {
        [b.attackerUuid]: {
          uuid: b.attackerUuid, name: myTelemetry?.name || 'Atacante', color: '#38bdf8',
          x: 240, y: ARENA_H / 2, vx: 0, vy: 0, angle: 0,
          hull: 100, maxHull: 100, shield: 50, maxShield: 50,
          shieldDelay: 0, fireCd: 0, boostEnergy: 100,
          input: { moveX: 0, moveY: 0, aimAngle: 0, hasAim: false, fire: false, boost: false },
        },
        [b.defenderUuid]: {
          uuid: b.defenderUuid, name: b.opponentName || 'Defensor', color: '#fb923c',
          x: ARENA_W - 240, y: ARENA_H / 2, vx: 0, vy: 0, angle: Math.PI,
          hull: 100, maxHull: 100, shield: 50, maxShield: 50,
          shieldDelay: 0, fireCd: 0, boostEnergy: 100,
          input: { moveX: 0, moveY: 0, aimAngle: Math.PI, hasAim: false, fire: false, boost: false },
        },
      };

      const startMsg = {
        type: 'battle_start',
        battleId: b.id,
        mode: b.mode,
        arenaW: ARENA_W,
        arenaH: ARENA_H,
        attackerUuid: b.attackerUuid,
        defenderUuid: b.defenderUuid,
      };
      battleCh.send('battle_start', startMsg);
      onServerMsg(startMsg);
    }

    function finishHostBattle(b, winnerUuid, reason) {
      const payload = { battleId: b.id, mode: b.mode, winnerUuid, reason };
      battleCh.send('battle_result', payload);
      const isWin = winnerUuid === b.attackerUuid;
      onServerMsg({
        type: 'battle_result',
        battleId: b.id,
        mode: b.mode,
        victory: isWin,
        shipDestroyed: !isWin,
        opponentName: b.opponentName,
        rewardPixels: isWin ? REWARD_PIXELS : 0,
        reason,
      });
      cleanupBattleChannel();
    }

    function stepHostBattle() {
      const b = activeBattle;
      if (!b || b.role !== 'attacker') return;

      if (b.state === 'COUNTDOWN') {
        const elapsed = Math.floor((Date.now() - b.createdAt) / 1000);
        const rem = Math.max(0, COUNTDOWN_SECONDS - elapsed);
        if (rem !== b.lastCd) {
          b.lastCd = rem;
          const cd = { type: 'battle_countdown', battleId: b.id, secondsLeft: rem, ready: b.ready };
          battleCh.send('battle_countdown', cd);
          onServerMsg(cd);
        }
        if (rem <= 0 || (b.ready[b.attackerUuid] && b.ready[b.defenderUuid])) {
          startHostFight(b);
        }
        return;
      }

      if (b.state !== 'FIGHTING') return;
      b.timeLeft = Math.max(0, b.timeLeft - DT);
      const events = [];
      const shipList = Object.values(b.ships);

      for (const s of shipList) {
        const inp = s.input || {};
        let mx = Number(inp.moveX) || 0;
        let my = Number(inp.moveY) || 0;
        const mag = Math.hypot(mx, my);
        if (mag > 1) { mx /= mag; my /= mag; }
        const boosting = Boolean(inp.boost) && s.boostEnergy > 5 && mag > 0.1;
        s.boostEnergy = boosting ? Math.max(0, s.boostEnergy - 38 * DT) : Math.min(100, s.boostEnergy + 18 * DT);
        const accel = boosting ? 980 : 620;
        const maxSpeed = boosting ? 450 : 300;
        s.vx = (s.vx + mx * accel * DT) * Math.pow(0.22, DT);
        s.vy = (s.vy + my * accel * DT) * Math.pow(0.22, DT);
        const sp = Math.hypot(s.vx, s.vy);
        if (sp > maxSpeed) { s.vx = (s.vx / sp) * maxSpeed; s.vy = (s.vy / sp) * maxSpeed; }
        s.x = Math.max(34, Math.min(ARENA_W - 34, s.x + s.vx * DT));
        s.y = Math.max(34, Math.min(ARENA_H - 34, s.y + s.vy * DT));
        if (inp.hasAim && Number.isFinite(inp.aimAngle)) s.angle = inp.aimAngle;
        else if (mag > 0.15) s.angle = Math.atan2(my, mx);

        s.shieldDelay = Math.max(0, s.shieldDelay - DT);
        if (s.shieldDelay <= 0 && s.shield < s.maxShield) s.shield = Math.min(s.maxShield, s.shield + 8 * DT);
        s.fireCd = Math.max(0, s.fireCd - DT);
        if (inp.fire && s.fireCd <= 0) {
          s.fireCd = 0.24;
          const cos = Math.cos(s.angle), sin = Math.sin(s.angle);
          b.bolts.push({
            id: b.nextBoltId++, owner: s.uuid, color: s.color,
            x: s.x + cos * 30, y: s.y + sin * 30,
            vx: cos * 720 + s.vx * 0.25, vy: sin * 720 + s.vy * 0.25,
            life: 1.65,
          });
        }
      }

      const aliveBolts = [];
      for (const bolt of b.bolts) {
        bolt.x += bolt.vx * DT;
        bolt.y += bolt.vy * DT;
        bolt.life -= DT;
        if (bolt.life <= 0 || bolt.x < 0 || bolt.x > ARENA_W || bolt.y < 0 || bolt.y > ARENA_H) continue;
        let hit = false;
        for (const s of shipList) {
          if (s.uuid === bolt.owner) continue;
          if (Math.hypot(s.x - bolt.x, s.y - bolt.y) <= 28) {
            hit = true;
            s.shieldDelay = 3.5;
            let dmg = 14;
            if (s.shield > 0) {
              const ab = Math.min(s.shield, dmg);
              s.shield -= ab;
              dmg -= ab;
              events.push({ type: 'shield_hit', x: bolt.x, y: bolt.y, target: s.uuid });
            }
            if (dmg > 0) {
              s.hull = Math.max(0, s.hull - dmg);
              events.push({ type: 'hull_hit', x: bolt.x, y: bolt.y, target: s.uuid });
            }
            break;
          }
        }
        if (!hit) aliveBolts.push(bolt);
      }
      b.bolts = aliveBolts;

      const att = b.ships[b.attackerUuid];
      const def = b.ships[b.defenderUuid];
      const snap = {
        type: 'battle_state',
        battleId: b.id,
        timeLeft: Math.ceil(b.timeLeft),
        ships: shipList.map((s) => ({
          uuid: s.uuid, name: s.name, color: s.color,
          x: Math.round(s.x), y: Math.round(s.y), angle: Number(s.angle.toFixed(3)),
          hull: Math.round(s.hull), maxHull: s.maxHull,
          shield: Math.round(s.shield), maxShield: s.maxShield,
          boost: Math.round(s.boostEnergy),
          thrusting: Math.hypot(s.vx, s.vy) > 45,
        })),
        bolts: b.bolts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), color: p.color })),
        events,
      };
      onServerMsg(snap);
      if (++b._netTick % 2 === 0 || events.length > 0) {
        battleCh.send('battle_state', snap);
      }

      if (def.hull <= 0) {
        finishHostBattle(b, b.attackerUuid, 'Nave defensora destruída pelo Canhão de Plasma!');
      } else if (att.hull <= 0) {
        finishHostBattle(b, b.defenderUuid, 'Nave atacante destruída pelo Canhão de Plasma!');
      } else if (b.timeLeft <= 0) {
        const win = (att.hull + att.shield) >= (def.hull + def.shield) ? b.attackerUuid : b.defenderUuid;
        finishHostBattle(b, win, 'Tempo esgotado — vitória por integridade de casco!');
      }
    }

    galaxyCh.onPresence((state) => {
      const next = new Map();
      for (const entry of Object.values(state || {})) {
        const metas = entry && entry.metas;
        if (!Array.isArray(metas) || !metas.length) continue;
        const latest = metas[metas.length - 1];
        if (latest && latest.uuid) next.set(latest.uuid, latest);
      }
      presenceMap = next;
      recomputeTargets();
    });

    galaxyCh.onBroadcast('battle_alert', (msg) => {
      if (!myTelemetry || msg.targetUuid !== myTelemetry.uuid || activeBattle) return;
      activeBattle = {
        id: msg.battleId,
        role: 'defender',
        mode: msg.mode,
        attackerUuid: msg.attackerUuid,
        defenderUuid: myTelemetry.uuid,
        opponentName: msg.attackerName || 'Inimigo',
        ready: {},
        state: 'COUNTDOWN',
      };
      galaxyCh.track({ ...myTelemetry, battleId: msg.battleId });
      joinBattleChannel(activeBattle);
      onServerMsg({
        type: 'battle_alert',
        battleId: msg.battleId,
        role: 'defender',
        mode: msg.mode,
        modeLabel: msg.modeLabel,
        locationLabel: msg.locationLabel,
        opponentName: msg.attackerName || 'Inimigo',
        secondsLeft: COUNTDOWN_SECONDS,
      });
    });

    galaxyCh.subscribe();

    return {
      isSupabase: true,
      send(obj) {
        if (!obj || !obj.type) return;
        if (obj.type === 'telemetry') {
          myTelemetry = {
            uuid: obj.uuid,
            name: obj.name || 'Piloto',
            worldId: obj.worldId || '',
            systemCoord: obj.systemCoord || '',
            shipCoord: obj.shipCoord || '',
            flying: Boolean(obj.flying),
            hasShip: Boolean(obj.hasShip),
            shipDestroyed: Boolean(obj.shipDestroyed),
            onOwnShip: Boolean(obj.onOwnShip),
            teamUuid: obj.teamUuid || '',
            battleId: activeBattle ? activeBattle.id : null,
          };
          const now = Date.now();
          const teleSig = JSON.stringify(myTelemetry);
          const changed = teleSig !== lastTrackedSig;
          // Respeita rate limit do Supabase Presence: só envia se mudou (>=3s) ou heartbeat a cada 25s
          if ((changed && now - lastPresenceTrackAt > 3000) || (now - lastPresenceTrackAt > 25000)) {
            lastPresenceTrackAt = now;
            lastTrackedSig = teleSig;
            galaxyCh.track(myTelemetry);
          }
          recomputeTargets();
          return;
        }

        if (obj.type === 'initiate_attack') {
          if (!myTelemetry || activeBattle) return;
          const target = presenceMap.get(obj.targetUuid);
          const enc = computeEncounter(myTelemetry, target);
          if (!target || !enc) {
            onServerMsg({ type: 'attack_error', error: 'Alvo fora de alcance ou já em combate.' });
            return;
          }
          const battleId = randomId('bat');
          activeBattle = {
            id: battleId,
            role: 'attacker',
            mode: enc.mode,
            attackerUuid: myTelemetry.uuid,
            defenderUuid: target.uuid,
            opponentName: target.name || 'Piloto',
            ready: {},
            state: 'COUNTDOWN',
            createdAt: Date.now(),
            lastCd: -1,
            _netTick: 0,
            loopTimer: null,
          };
          galaxyCh.track({ ...myTelemetry, battleId });
          joinBattleChannel(activeBattle);
          galaxyCh.send('battle_alert', {
            battleId,
            targetUuid: target.uuid,
            attackerUuid: myTelemetry.uuid,
            attackerName: myTelemetry.name || 'Piloto',
            mode: enc.mode,
            modeLabel: enc.modeLabel,
            locationLabel: enc.locationLabel,
          });
          onServerMsg({
            type: 'battle_alert',
            battleId,
            role: 'attacker',
            mode: enc.mode,
            modeLabel: enc.modeLabel,
            locationLabel: enc.locationLabel,
            opponentName: target.name || 'Piloto',
            secondsLeft: COUNTDOWN_SECONDS,
          });
          activeBattle.loopTimer = setInterval(stepHostBattle, Math.round(1000 / TICK_HZ));
          return;
        }

        if (obj.type === 'teleport_ready') {
          if (!activeBattle || !myTelemetry) return;
          if (activeBattle.role === 'attacker') {
            activeBattle.ready[myTelemetry.uuid] = true;
          } else if (battleCh) {
            battleCh.send('teleport_ready', { battleId: activeBattle.id, uuid: myTelemetry.uuid });
          }
          return;
        }

        if (obj.type === 'battle_input') {
          if (!activeBattle || !myTelemetry) return;
          if (activeBattle.role === 'attacker') {
            const s = activeBattle.ships && activeBattle.ships[myTelemetry.uuid];
            if (s) s.input = obj;
          } else if (battleCh) {
            battleCh.send('battle_input', { uuid: myTelemetry.uuid, input: obj });
          }
        }
      },
    };
  }

  // =========================================================================
  // API Pública Global (inicializada após /api/config em web/index.html)
  // =========================================================================
  let sharedClient = null;
  let sharedConfig = null;

  window.__SPACEBOUND_SUPABASE__ = {
    configure(cfg) {
      sharedConfig = cfg || {};
      if (cfg && cfg.supabaseUrl && cfg.supabaseAnonKey) {
        if (!sharedClient || sharedClient.supabaseUrl !== cfg.supabaseUrl || sharedClient.anonKey !== cfg.supabaseAnonKey) {
          sharedClient = new SupabaseRealtimeClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        }
      }
    },
    isConfigured() {
      return Boolean(sharedClient && sharedConfig && sharedConfig.supabaseUrl && sharedConfig.supabaseAnonKey);
    },
    getConfig() {
      return sharedConfig || {};
    },
    openGameSocket() {
      if (!sharedClient) return null;
      return createSupabaseGameSocket(sharedClient);
    },
    createBattleTransport(onServerMsg) {
      if (!sharedClient) return null;
      return createSupabaseBattleTransport(sharedClient, onServerMsg);
    },
  };
})();
