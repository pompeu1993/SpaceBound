/**
 * SpaceBound — Cliente Nativo Supabase Realtime (Zero Dependências Externas / 100% COEP-Safe)
 *
 * - Conecta diretamente ao Phoenix WebSocket do Supabase Realtime
 *   (wss://<project>.supabase.co/realtime/v1/websocket?apikey=...&vsn=1.0.0)
 * - Suporta Broadcast e Presence sem depender de CDN de terceiros (compatível com COEP require-corp no iOS/Android).
 * - Túnel Binário para o UniverseServer (openGameSocket) -> ponte com web/starbound_server_host.mjs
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
  };
})();
