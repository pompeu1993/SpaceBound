/**
 * Host Node.js para o Servidor Dedicado Compartilhado do SpaceBound (OpenStarbound UniverseServer)
 * - Roda o binário Wasm Node (starbound_server.js) com acesso direto ao disco (NODERAWFS)
 * - Aceita clientes locais via TCP (127.0.0.1:21026) vindos do proxy /ws do web/server.py
 * - Quando SUPABASE_URL + SUPABASE_ANON_KEY estão configurados (.env ou ambiente),
 *   também conecta via Supabase Realtime para aceitar jogadores online vindos do Vercel (PC e Mobile)
 *   sem necessidade de abrir portas no roteador!
 */

import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startBattleCoordinator } from './battle_coordinator.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Carrega .env da raiz do projeto se existir (sem sobrescrever variáveis já definidas no ambiente)
function loadDotEnv() {
  for (const envPath of [path.join(__dirname, '..', '.env'), path.join(__dirname, '.env')]) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env)) process.env[key] = val;
      }
    } catch {}
  }
}
loadDotEnv();

const battleCoord = startBattleCoordinator();

const BRIDGE_PORT = Number(process.env.STARBOUND_BRIDGE_PORT || 21026);
const STATUS_PORT = Number(process.env.STARBOUND_STATUS_PORT || 21027);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_ANON_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const NODE_ID = process.env.SPACEBOUND_NODE_ID || `node-${os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '')}`;
const RAW_CHUNK_BYTES = 120 * 1024;
const BATCH_MAX_RAW_BYTES = 72 * 1024; // ~96 KB em base64 (bem abaixo do limite de 250 KB do Supabase Realtime)
const BATCH_INTERVAL_MS = 33; // Máx ~30 broadcasts/s por jogador (reduz 5-10x o tráfego para ficar seguro sob 100 msg/s)
const BATCH_MICRO_COALESCE_MS = 4; // Agrupa pacotes gerados no mesmo tick com latência imperceptível (~4ms)
const BATCH_MAX_FRAMES = 96;
const SUPA_IDLE_TIMEOUT_MS = 45000; // Desconecta sessões fantasmas após 45s sem qualquer pacote do cliente

process.chdir(__dirname);
fs.mkdirSync(path.join(__dirname, 'server_storage', 'universe'), { recursive: true });
fs.mkdirSync(path.join(__dirname, 'server_storage', 'logs'), { recursive: true });

const require = createRequire(import.meta.url);

let mod = null;
let serverReady = false;
let nextConnId = 1;
const clients = new Map(); // connId -> { type: 'tcp'|'supabase', sendFrame(buf), close() }

// Buffer reutilizável no heap Wasm para copiar pacotes rapidamente sem fragmentar malloc
let scratchPtr = 0;
let scratchCap = 0;
const EMPTY_U8 = new Uint8Array(0);

function refreshHeap(needEnd) {
  if (!mod) return;
  if (!mod.HEAPU8 || needEnd > mod.HEAPU8.length) {
    try {
      mod.ccall('server_ws_push_incoming', null, ['number', 'array', 'number'], [0, EMPTY_U8, 0]);
    } catch {}
  }
}

function ensureScratch(size) {
  if (!mod || !mod._malloc) return 0;
  if (size <= scratchCap && scratchPtr) {
    refreshHeap(scratchPtr + size);
    return scratchPtr;
  }
  if (scratchPtr) {
    try { mod._free(scratchPtr); } catch {}
  }
  scratchCap = Math.max(size, 512 * 1024);
  scratchPtr = mod._malloc(scratchCap) >>> 0;
  refreshHeap(scratchPtr + size);
  return scratchPtr;
}

function pushIncomingPacket(connId, payloadBuf) {
  if (!mod || !serverReady || !payloadBuf || !payloadBuf.length) return;
  const ptr = ensureScratch(payloadBuf.length);
  if (ptr) {
    mod.HEAPU8.set(payloadBuf, ptr);
    mod._server_ws_push_incoming(connId, ptr, payloadBuf.length);
  }
}

function writeTcpFrame(sock, payloadBuf) {
  if (!sock || sock.destroyed) return;
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(payloadBuf.length, 0);
  sock.write(header);
  sock.write(payloadBuf);
}

let flushing = false;
const pendingClosed = new Set();

function flushConn(connId) {
  if (!mod || !serverReady) return;
  const client = clients.get(connId);
  if (!client) return;
  while (true) {
    const sz = mod._server_ws_peek_outgoing_size(connId);
    if (sz < 0) break;
    if (sz === 0) {
      mod._server_ws_pop_outgoing(connId, 0, 0);
      continue;
    }
    const ptr = ensureScratch(sz);
    if (!ptr) break;
    const copied = mod._server_ws_pop_outgoing(connId, ptr, sz);
    if (copied > 0) {
      refreshHeap(ptr + copied);
      const copyBuf = Buffer.from(mod.HEAPU8.subarray(ptr, ptr + copied));
      if (copyBuf.length === copied) {
        client.sendFrame(copyBuf);
      }
    }
  }
}

globalThis.__sbServerFlush = () => {};

globalThis.__sbServerClosed = (connId) => {
  pendingClosed.add(connId);
};

globalThis.__sbServerReady = () => {
  serverReady = true;
  console.log(`[SpaceBound Dedicated Server] PRONTO! Ponte local ativa em 127.0.0.1:${BRIDGE_PORT}`);
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    startSupabaseRealtimeBridge();
  }
};

// =========================================================================
// 1. Ponte TCP local para conexões WebSocket do web/server.py
// =========================================================================
const bridgeServer = net.createServer((sock) => {
  sock.setNoDelay(true);
  if (!serverReady || !mod) {
    console.warn('[Bridge] Cliente recusado: servidor dedicado ainda carregando assets...');
    sock.destroy();
    return;
  }

  const connId = nextConnId++;
  clients.set(connId, {
    type: 'tcp',
    sendFrame: (buf) => writeTcpFrame(sock, buf),
    close: () => { try { sock.end(); } catch {} },
  });

  let ok = 0;
  try {
    ok = mod._server_ws_connect(connId);
  } catch (e) {
    console.error(`[Bridge] Erro ao conectar connId=${connId}:`, e);
  }
  if (!ok) {
    clients.delete(connId);
    sock.destroy();
    return;
  }
  console.log(`[Bridge-Local] Jogador conectado (connId=${connId}, ativos=${clients.size})`);

  let recvBuf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    recvBuf = recvBuf.length ? Buffer.concat([recvBuf, chunk]) : chunk;
    while (recvBuf.length >= 4) {
      const frameLen = recvBuf.readUInt32BE(0);
      if (frameLen > 64 * 1024 * 1024) {
        sock.destroy();
        return;
      }
      if (recvBuf.length < 4 + frameLen) break;
      const payload = recvBuf.subarray(4, 4 + frameLen);
      recvBuf = recvBuf.subarray(4 + frameLen);
      if (frameLen > 0) pushIncomingPacket(connId, payload);
    }
  });

  const cleanup = () => {
    if (clients.has(connId)) {
      clients.delete(connId);
      try { mod._server_ws_disconnect(connId); } catch {}
      console.log(`[Bridge-Local] Jogador desconectado (connId=${connId}, ativos=${clients.size})`);
    }
  };
  sock.on('close', cleanup);
  sock.on('error', cleanup);
});

bridgeServer.listen(BRIDGE_PORT, '127.0.0.1', () => {
  console.log(`[Bridge] Escutando conexoes WebSocket locais em 127.0.0.1:${BRIDGE_PORT}`);
});

// =========================================================================
// 2. Ponte Outbound Supabase Realtime (Multiplayer Online para Vercel / Mobile)
// =========================================================================
let supaBridgeActive = false;

function startSupabaseRealtimeBridge() {
  if (supaBridgeActive || typeof WebSocket === 'undefined') return;
  supaBridgeActive = true;

  const wsUrl = `${SUPABASE_URL.replace(/^http/i, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_ANON_KEY)}&vsn=1.0.0`;
  let ws = null;
  let refCounter = 1;
  let hbTimer = null;
  const sessionsBySid = new Map(); // sid -> { connId, topic, txSeq, rxBuffers, ready }
  const pendingJoinCallbacks = new Map(); // ref -> fn

  const nextRef = () => String(refCounter++);
  const rawSend = (obj) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  };
  const joinTopic = (topic, onJoined = null) => {
    const ref = nextRef();
    if (onJoined) pendingJoinCallbacks.set(ref, onJoined);
    rawSend({
      topic,
      event: 'phx_join',
      payload: { config: { broadcast: { ack: false, self: false }, presence: { key: '' } } },
      ref,
    });
  };
  const sendBroadcast = (topic, event, payload) => {
    rawSend({
      topic,
      event: 'broadcast',
      payload: { type: 'broadcast', event, payload },
      ref: nextRef(),
    });
  };

  function flushSupaBatch(sess) {
    if (!sess) return;
    if (sess.txTimer) {
      clearTimeout(sess.txTimer);
      sess.txTimer = null;
    }
    if (!sess.txQueue.length) return;
    const frames = sess.txQueue.splice(0, sess.txQueue.length);
    sess.txQueueBytes = 0;
    sess.lastFlushAt = Date.now();
    const q = ++sess.txSeq;
    sess.txCount += frames.length;
    sendBroadcast(sess.topic, 's2c_b', {
      s: sess.sid,
      q,
      f: frames.map((b) => b.toString('base64')),
    });
  }

  function queueSupaFrame(sess, buf) {
    if (!sess || !buf || !buf.length) return;
    if (buf.length > BATCH_MAX_RAW_BYTES) {
      flushSupaBatch(sess);
      const totalChunks = Math.max(1, Math.ceil(buf.length / RAW_CHUNK_BYTES));
      const q = ++sess.txSeq;
      sess.txCount++;
      sess.lastFlushAt = Date.now();
      for (let i = 0; i < totalChunks; i++) {
        const slice = buf.subarray(i * RAW_CHUNK_BYTES, Math.min((i + 1) * RAW_CHUNK_BYTES, buf.length));
        sendBroadcast(sess.topic, 's2c', { s: sess.sid, q, i, n: totalChunks, d: slice.toString('base64') });
      }
      return;
    }
    if (sess.txQueue.length > 0 && (sess.txQueueBytes + buf.length > BATCH_MAX_RAW_BYTES || sess.txQueue.length >= BATCH_MAX_FRAMES)) {
      flushSupaBatch(sess);
    }
    sess.txQueue.push(buf);
    sess.txQueueBytes += buf.length;
    if (!sess.txTimer) {
      const elapsed = Date.now() - (sess.lastFlushAt || 0);
      const delay = elapsed >= BATCH_INTERVAL_MS ? BATCH_MICRO_COALESCE_MS : Math.max(BATCH_MICRO_COALESCE_MS, BATCH_INTERVAL_MS - elapsed);
      sess.txTimer = setTimeout(() => flushSupaBatch(sess), delay);
    }
  }

  function deliverOrderedIncoming(sess, seq, frames) {
    if (!sess || !Array.isArray(frames) || !frames.length) return;
    const pushAll = (list) => {
      for (const fullBuf of list) {
        if (!fullBuf || !fullBuf.length) continue;
        sess.rxCount++;
        if (sess.ready) pushIncomingPacket(sess.connId, fullBuf);
        else sess.earlyIncoming.push(fullBuf);
      }
    };
    const q = Number(seq) || 0;
    if (q <= 0) {
      pushAll(frames);
      return;
    }
    if (q < sess.rxNextSeq) return; // duplicado
    if (q === sess.rxNextSeq) {
      pushAll(frames);
      sess.rxNextSeq++;
      while (sess.rxPending.has(sess.rxNextSeq)) {
        const nextList = sess.rxPending.get(sess.rxNextSeq);
        sess.rxPending.delete(sess.rxNextSeq);
        pushAll(nextList);
        sess.rxNextSeq++;
      }
      if (!sess.rxPending.size && sess.rxStallTimer) {
        clearTimeout(sess.rxStallTimer);
        sess.rxStallTimer = null;
      }
      return;
    }
    sess.rxPending.set(q, frames);
    if (!sess.rxStallTimer) {
      sess.rxStallTimer = setTimeout(() => {
        sess.rxStallTimer = null;
        if (!sessionsBySid.has(sess.sid) || !sess.rxPending.size) return;
        const keys = Array.from(sess.rxPending.keys()).sort((a, b) => a - b);
        for (const k of keys) {
          const list = sess.rxPending.get(k);
          sess.rxPending.delete(k);
          pushAll(list);
          sess.rxNextSeq = Math.max(sess.rxNextSeq, k + 1);
        }
      }, 1500);
    }
  }

  function closeSupaSession(sid, notifyRemote = true) {
    const sess = sessionsBySid.get(sid);
    if (!sess) return;
    if (sess.txTimer) {
      clearTimeout(sess.txTimer);
      sess.txTimer = null;
    }
    if (sess.rxStallTimer) {
      clearTimeout(sess.rxStallTimer);
      sess.rxStallTimer = null;
    }
    sessionsBySid.delete(sid);
    if (notifyRemote) {
      sendBroadcast(sess.topic, 's2c_close', { s: sid });
    }
    rawSend({ topic: sess.topic, event: 'phx_leave', payload: {}, ref: nextRef() });
    if (clients.has(sess.connId)) {
      clients.delete(sess.connId);
      try { mod._server_ws_disconnect(sess.connId); } catch {}
      console.log(`[Bridge-Supabase] Jogador desconectado (sid=${sid}, connId=${sess.connId}, ativos=${clients.size})`);
    }
  }

  // Limpeza automática de sessões fantasmas (abas fechadas sem c2s_close) para nunca saturar Supabase Realtime
  setInterval(() => {
    const now = Date.now();
    for (const [sid, sess] of Array.from(sessionsBySid.entries())) {
      if (now - (sess.lastRxAt || sess.createdAt || now) > SUPA_IDLE_TIMEOUT_MS) {
        console.warn(`[Bridge-Supabase] Encerrando sessão inativa/fantasma (sid=${sid}, connId=${sess.connId}, sem pacotes há ${Math.round((now - (sess.lastRxAt || now)) / 1000)}s)`);
        closeSupaSession(sid, false);
      }
    }
  }, 5000);

  function connectSupa() {
    console.log(`[Bridge-Supabase] Conectando ao canal Supabase Realtime (${SUPABASE_URL})...`);
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      console.log('[Bridge-Supabase] Conectado! Aceitando jogadores online do Vercel/Mobile em realtime:spacebound-net-lobby');
      pendingJoinCallbacks.clear();
      joinTopic('realtime:spacebound-net-lobby');
      clearInterval(hbTimer);
      hbTimer = setInterval(() => {
        rawSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: nextRef() });
      }, 25000);
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }

      if (msg.event === 'phx_error' || (msg.payload && msg.payload.status === 'error')) {
        console.warn('[Bridge-Supabase] Aviso/Erro Realtime:', JSON.stringify({ event: msg.event, topic: msg.topic, payload: msg.payload }).slice(0, 300));
      }

      if (msg.event === 'phx_reply' && msg.ref && pendingJoinCallbacks.has(msg.ref)) {
        const cb = pendingJoinCallbacks.get(msg.ref);
        pendingJoinCallbacks.delete(msg.ref);
        if (msg.payload && msg.payload.status === 'ok') {
          try { cb(); } catch {}
        }
        return;
      }

      if (msg.event !== 'broadcast' || !msg.payload) return;

      const evName = msg.payload.event;
      const data = msg.payload.payload || {};

      if (msg.topic === 'realtime:spacebound-net-lobby' && evName === 'client_connect' && data.s) {
        const sid = String(data.s);
        if (sessionsBySid.has(sid)) {
          // Cliente repetiu client_connect enquanto aguardava ACK -> reenvia ACK se já entrou no canal
          const existing = sessionsBySid.get(sid);
          if (existing && existing.ready) {
            existing.lastRxAt = Date.now();
            sendBroadcast(existing.topic, 's2c_ack', { s: sid, nodeId: NODE_ID, batched: true });
          }
          return;
        }
        const topic = `realtime:spacebound-net-${sid}`;
        const connId = nextConnId++;
        const now = Date.now();

        const sess = {
          connId, sid, topic,
          createdAt: now, lastRxAt: now, lastFlushAt: 0,
          txSeq: 0, txQueue: [], txQueueBytes: 0, txTimer: null,
          rxNextSeq: 1, rxPending: new Map(), rxStallTimer: null,
          rxBuffers: new Map(), ready: false, earlyIncoming: [],
          rxCount: 0, txCount: 0,
        };
        sessionsBySid.set(sid, sess);

        // Entra no canal dedicado da sessão, registra connId no UniverseServer ANTES de enviar s2c_ack
        // (garante que ProtocolRequestPacket do cliente nunca chegue antes de _server_ws_connect!)
        joinTopic(topic, () => {
          if (!sessionsBySid.has(sid)) return;

          clients.set(connId, {
            type: 'supabase',
            sendFrame: (buf) => queueSupaFrame(sess, buf),
            close: () => {
              flushSupaBatch(sess);
              closeSupaSession(sid, true);
            },
          });

          let ok = 0;
          try { ok = mod._server_ws_connect(connId); } catch {}
          if (!ok) {
            closeSupaSession(sid, true);
            return;
          }

          sess.ready = true;
          // Drena quaisquer pacotes c2s que tenham chegado durante o phx_join
          while (sess.earlyIncoming.length) {
            pushIncomingPacket(sess.connId, sess.earlyIncoming.shift());
          }
          // Só envia s2c_ack DEPOIS de connId estar 100% pronto no UniverseServer!
          sendBroadcast(topic, 's2c_ack', { s: sid, nodeId: NODE_ID, batched: true });
          console.log(`[Bridge-Supabase] Jogador online conectado via Vercel/Supabase (sid=${sid}, connId=${connId}, ativos=${clients.size})`);
        });
        return;
      }

      if (evName === 'c2s_b' && data.s && Array.isArray(data.f)) {
        const sess = sessionsBySid.get(String(data.s));
        if (!sess) return;
        sess.lastRxAt = Date.now();
        const frames = data.f.map((b64) => Buffer.from(b64 || '', 'base64'));
        deliverOrderedIncoming(sess, data.q, frames);
        return;
      }

      if (evName === 'c2s' && data.s) {
        const sess = sessionsBySid.get(String(data.s));
        if (!sess) return;
        sess.lastRxAt = Date.now();
        const { q, i, n, d } = data;
        const chunk = Buffer.from(d || '', 'base64');
        if (n <= 1) {
          deliverOrderedIncoming(sess, q, [chunk]);
          return;
        }
        let entry = sess.rxBuffers.get(q);
        if (!entry) {
          entry = { parts: new Array(n), count: 0, total: n };
          sess.rxBuffers.set(q, entry);
        }
        if (!entry.parts[i]) {
          entry.parts[i] = chunk;
          entry.count++;
        }
        if (entry.count === entry.total) {
          sess.rxBuffers.delete(q);
          deliverOrderedIncoming(sess, q, [Buffer.concat(entry.parts)]);
        }
        return;
      }

      if (evName === 'c2s_close' && data.s) {
        closeSupaSession(String(data.s), false);
      }
    };

    ws.onclose = () => {
      clearInterval(hbTimer);
      for (const sid of Array.from(sessionsBySid.keys())) {
        closeSupaSession(sid, false);
      }
      console.warn('[Bridge-Supabase] Conexão perdida — reconectando em 3s...');
      setTimeout(connectSupa, 3000);
    };

    ws.onerror = () => {};
  }

  connectSupa();

  // Heartbeat periódico na tabela sb_server_nodes para /api/server-status no Vercel
  if (SUPABASE_SERVICE_ROLE_KEY) {
    const sendHeartbeat = () => {
      const count = serverReady && mod && mod._server_ws_client_count ? mod._server_ws_client_count() : clients.size;
      const hbHeaders = {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      };
      if (SUPABASE_SERVICE_ROLE_KEY.startsWith('eyJ')) {
        hbHeaders.Authorization = `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`;
      }
      fetch(`${SUPABASE_URL}/rest/v1/sb_server_nodes?on_conflict=node_id`, {
        method: 'POST',
        headers: hbHeaders,
        body: JSON.stringify([{
          node_id: NODE_ID,
          server_name: 'SpaceBound - Principal',
          status: serverReady ? 'online' : 'starting',
          clients_count: count,
          transport: 'supabase-realtime',
          ws_url: process.env.GAME_WS_URL || null,
          last_heartbeat: new Date().toISOString(),
        }]),
      }).catch(() => {});
    };
    sendHeartbeat();
    setInterval(sendHeartbeat, 15000);
  }
}

// Drenagem segura fora da mailbox Emscripten (8ms = 125Hz)
setInterval(() => {
  if (!serverReady || flushing) return;
  flushing = true;
  try {
    if (pendingClosed.size) {
      for (const connId of pendingClosed) {
        const cl = clients.get(connId);
        if (cl) {
          clients.delete(connId);
          cl.close();
        }
      }
      pendingClosed.clear();
    }
    for (const connId of clients.keys()) {
      flushConn(connId);
    }
  } finally {
    flushing = false;
  }
}, 8);

// Mini endpoint de status local para o web/server.py
const statusServer = http.createServer((req, res) => {
  const activeClients = serverReady && mod && mod._server_ws_client_count ? mod._server_ws_client_count() : 0;
  const body = JSON.stringify({
    ready: serverReady,
    clients: activeClients,
    sockets: clients.size,
    supabaseBridge: supaBridgeActive,
  });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(body);
});
statusServer.listen(STATUS_PORT, '127.0.0.1');

function shutdown() {
  console.log('[SpaceBound Dedicated Server] Encerrando e salvando universo...');
  try {
    if (mod && mod._server_ws_shutdown) mod._server_ws_shutdown();
  } catch {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (!process.argv.includes('-bootconfig')) {
  process.argv.push('-bootconfig', 'server_sbinit.config');
}

globalThis.Module = {
  print: (text) => console.log(`[SERVER] ${text}`),
  printErr: (text) => console.error(`[SERVER-ERR] ${text}`),
  onRuntimeInitialized: () => {
    console.log('[SpaceBound Dedicated Server] Runtime Wasm Node inicializado, carregando bancos de dados...');
  },
};

const serverJsPath = path.join(__dirname, 'starbound_server.js');
if (!fs.existsSync(serverJsPath)) {
  console.error(`ERRO: ${serverJsPath} nao encontrado!`);
  process.exit(1);
}
mod = require(serverJsPath);
