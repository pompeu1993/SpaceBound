/**
 * SpaceBound — Gerenciador Rápido e Inteligente de Cache & Dependências
 *
 * - Verifica instantaneamente se as dependências (packed.pak) já estão instaladas no dispositivo
 *   (OPFS com suporte nativo a Desktop, Android Chrome e iOS Safari via Dedicated Worker SyncAccessHandle,
 *   além de fallback em IndexedDB chunked).
 * - Se JÁ estiver instalado e íntegro (assinatura SBAsset6), pula 100% do download e monta direto no WASMFS.
 * - Se NÃO estiver instalado, baixa automaticamente (arquivo direto OU manifesto particionado para Supabase/CDN),
 *   salva no cache persistente e monta simultaneamente no WASMFS.
 */
(function () {
  'use strict';

  const OPFS_PAK_FILENAME = 'starbound_packed_v1.pak';
  const IDB_NAME = 'SpaceBoundAssetCacheV1';
  const IDB_STORE = 'chunks';
  const IDB_META_STORE = 'meta';
  const IDB_CHUNK_SIZE = 16 * 1024 * 1024; // 16 MB por bloco no IndexedDB
  const MIN_VALID_PAK_BYTES = 100 * 1024 * 1024; // 100 MB mínimo para packed.pak válido
  const MOUNT_CHUNK_SIZE = 64 * 1024 * 1024; // 64 MB por fatia ao montar do cache para WASMFS

  // Worker inline para gravação rápida em OPFS (necessário no iOS Safari que só suporta createSyncAccessHandle em Worker)
  const OPFS_WRITER_WORKER_SRC = `
    let accessHandle = null;
    let writeOffset = 0;
    self.onmessage = async (ev) => {
      const msg = ev.data || {};
      const id = msg.id;
      try {
        if (msg.cmd === 'open') {
          const root = await navigator.storage.getDirectory();
          const fh = await root.getFileHandle(msg.filename, { create: true });
          if (typeof fh.createSyncAccessHandle !== 'function') {
            throw new Error('createSyncAccessHandle indisponivel');
          }
          accessHandle = await fh.createSyncAccessHandle();
          accessHandle.truncate(0);
          writeOffset = 0;
          self.postMessage({ id, ok: true });
        } else if (msg.cmd === 'write') {
          const u8 = new Uint8Array(msg.buffer);
          accessHandle.write(u8, { at: writeOffset });
          writeOffset += u8.byteLength;
          self.postMessage({ id, ok: true, offset: writeOffset });
        } else if (msg.cmd === 'close') {
          if (accessHandle) {
            accessHandle.flush();
            accessHandle.close();
            accessHandle = null;
          }
          self.postMessage({ id, ok: true });
        } else if (msg.cmd === 'abort') {
          if (accessHandle) {
            try { accessHandle.truncate(0); } catch {}
            try { accessHandle.close(); } catch {}
            accessHandle = null;
          }
          self.postMessage({ id, ok: true });
        }
      } catch (err) {
        self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
      }
    };
  `;

  function createOpfsWorkerWriter(filename) {
    return new Promise((resolve, reject) => {
      if (typeof Worker === 'undefined' || !navigator.storage || !navigator.storage.getDirectory) {
        reject(new Error('OPFS Worker indisponivel'));
        return;
      }
      const blob = new Blob([OPFS_WRITER_WORKER_SRC], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      const worker = new Worker(blobUrl);
      let reqId = 1;
      const pending = new Map();

      worker.onmessage = (ev) => {
        const { id, ok, error, offset } = ev.data || {};
        const p = pending.get(id);
        if (!p) return;
        pending.delete(id);
        if (ok) p.resolve(offset);
        else p.reject(new Error(error || 'Erro no OPFS Worker'));
      };
      worker.onerror = (err) => {
        for (const p of pending.values()) p.reject(err);
        pending.clear();
      };

      const call = (payload, transfer = []) =>
        new Promise((res, rej) => {
          const id = reqId++;
          pending.set(id, { resolve: res, reject: rej });
          worker.postMessage({ ...payload, id }, transfer);
        });

      call({ cmd: 'open', filename })
        .then(() => {
          resolve({
            backend: 'opfs-worker',
            async write(u8) {
              // Copia para buffer transferível para não invalidar o array original usado no WASMFS
              const copy = u8.slice();
              await call({ cmd: 'write', buffer: copy.buffer }, [copy.buffer]);
            },
            async close() {
              await call({ cmd: 'close' });
              worker.terminate();
              URL.revokeObjectURL(blobUrl);
            },
            async abort() {
              try { await call({ cmd: 'abort' }); } catch {}
              worker.terminate();
              URL.revokeObjectURL(blobUrl);
            },
          });
        })
        .catch((err) => {
          worker.terminate();
          URL.revokeObjectURL(blobUrl);
          reject(err);
        });
    });
  }

  async function openBestCacheWriter(expectedSize) {
    // 1. OPFS Main-Thread createWritable (Desktop Chrome / Edge / Android Chrome)
    if (navigator.storage && navigator.storage.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        const fh = await root.getFileHandle(OPFS_PAK_FILENAME, { create: true });
        if (typeof fh.createWritable === 'function') {
          const writable = await fh.createWritable();
          return {
            backend: 'opfs',
            async write(u8) {
              await writable.write(u8);
            },
            async close() {
              await writable.close();
            },
            async abort() {
              try { await writable.abort(); } catch {}
            },
          };
        }
      } catch {}

      // 2. OPFS Worker createSyncAccessHandle (iOS Safari / Firefox)
      try {
        return await createOpfsWorkerWriter(OPFS_PAK_FILENAME);
      } catch {}
    }

    // 3. IndexedDB Chunked Store (fallback universal)
    try {
      const db = await openIdb();
      await clearIdb(db);
      let buffer = new Uint8Array(IDB_CHUNK_SIZE);
      let bufLen = 0;
      let chunkIdx = 0;
      let totalWritten = 0;

      const flushChunk = async () => {
        if (bufLen === 0) return;
        const slice = buffer.slice(0, bufLen);
        await putIdb(db, IDB_STORE, chunkIdx++, slice);
        bufLen = 0;
      };

      return {
        backend: 'idb',
        async write(u8) {
          let srcOff = 0;
          while (srcOff < u8.byteLength) {
            const take = Math.min(IDB_CHUNK_SIZE - bufLen, u8.byteLength - srcOff);
            buffer.set(u8.subarray(srcOff, srcOff + take), bufLen);
            bufLen += take;
            srcOff += take;
            totalWritten += take;
            if (bufLen >= IDB_CHUNK_SIZE) {
              await flushChunk();
            }
          }
        },
        async close() {
          await flushChunk();
          await putIdb(db, IDB_META_STORE, 'packed_pak', {
            size: totalWritten,
            chunks: chunkIdx,
            expectedSize: expectedSize || totalWritten,
            savedAt: Date.now(),
          });
          db.close();
        },
        async abort() {
          try { await clearIdb(db); } catch {}
          try { db.close(); } catch {}
        },
      };
    } catch {}

    return null;
  }

  // --- Helpers IndexedDB ---
  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB indisponivel'));
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        if (!db.objectStoreNames.contains(IDB_META_STORE)) db.createObjectStore(IDB_META_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function putIdb(db, storeName, key, val) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function getIdb(db, storeName, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function clearIdb(db) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction([IDB_STORE, IDB_META_STORE], 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.objectStore(IDB_META_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function verifySbAsset6Header(blobOrFile) {
    try {
      const head = new Uint8Array(await blobOrFile.slice(0, 8).arrayBuffer());
      const sig = String.fromCharCode(...head);
      return sig === 'SBAsset6';
    } catch {
      return false;
    }
  }

  async function checkInstalled(expectedSize) {
    // Solicita persistência para o navegador não limpar o cache em background
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(() => {});
      }
    } catch {}

    // 1. Verifica OPFS primeiro (mais rápido)
    if (navigator.storage && navigator.storage.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        const handle = await root.getFileHandle(OPFS_PAK_FILENAME, { create: false });
        const file = await handle.getFile();
        if (file && file.size >= MIN_VALID_PAK_BYTES && (!expectedSize || file.size === expectedSize)) {
          const validHeader = await verifySbAsset6Header(file);
          if (validHeader) {
            return { backend: 'opfs', size: file.size, file };
          }
        }
      } catch {}
    }

    // 2. Fallback IndexedDB
    try {
      const db = await openIdb();
      const meta = await getIdb(db, IDB_META_STORE, 'packed_pak');
      db.close();
      if (meta && meta.size >= MIN_VALID_PAK_BYTES && meta.chunks > 0 && (!expectedSize || meta.size === expectedSize)) {
        return { backend: 'idb', size: meta.size, chunks: meta.chunks };
      }
    } catch {}

    return null;
  }

  async function clearCache() {
    if (navigator.storage && navigator.storage.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(OPFS_PAK_FILENAME);
      } catch {}
    }
    try {
      const db = await openIdb();
      await clearIdb(db);
      db.close();
    } catch {}
  }

  async function mountCachedToWasmFS(cached, FS, targetPath, onProgress) {
    try { FS.unlink(targetPath); } catch {}
    const stream = FS.open(targetPath, 'w+', 0o666);
    let offset = 0;

    try {
      if (cached.backend === 'opfs' && cached.file) {
        const file = cached.file;
        while (offset < file.size) {
          const end = Math.min(offset + MOUNT_CHUNK_SIZE, file.size);
          const buf = new Uint8Array(await file.slice(offset, end).arrayBuffer());
          FS.write(stream, buf, 0, buf.byteLength, offset);
          offset += buf.byteLength;
          if (onProgress) onProgress(offset, file.size);
          await new Promise((r) => setTimeout(r, 0));
        }
      } else if (cached.backend === 'idb') {
        const db = await openIdb();
        try {
          for (let i = 0; i < cached.chunks; i++) {
            const buf = await getIdb(db, IDB_STORE, i);
            if (!buf) throw new Error('Bloco corrompido no cache IndexedDB');
            const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
            FS.write(stream, u8, 0, u8.byteLength, offset);
            offset += u8.byteLength;
            if (onProgress) onProgress(offset, cached.size);
            await new Promise((r) => setTimeout(r, 0));
          }
        } finally {
          db.close();
        }
      }
    } finally {
      FS.close(stream);
    }
    try { FS.chmod(targetPath, 0o666); } catch {}
    return offset;
  }

  async function fetchWithRetry(url, retries = 3) {
    let lastErr = null;
    for (let attempt = 0; attempt < retries; attempt++) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      }
    }
    throw lastErr || new Error('Falha ao baixar dependência');
  }

  async function installFromDirectUrl(url, expectedSize, FS, targetPath, onProgress) {
    const res = await fetchWithRetry(url, 3);
    const total = parseInt(res.headers.get('Content-Length') || expectedSize || '0', 10);
    try { FS.unlink(targetPath); } catch {}
    const stream = FS.open(targetPath, 'w+', 0o666);
    const writer = await openBestCacheWriter(total);
    const reader = res.body.getReader();
    const WRITE_BATCH = 16 * 1024 * 1024; // Agrupa em blocos de 16 MB (10-20x mais rápido no OPFS!)
    let batchBuf = new Uint8Array(WRITE_BATCH);
    let batchLen = 0;
    let offset = 0;
    let lastProgressAt = 0;

    const flushBatch = async () => {
      if (batchLen === 0) return;
      const view = batchLen === batchBuf.byteLength ? batchBuf : batchBuf.subarray(0, batchLen);
      FS.write(stream, view, 0, view.byteLength, offset);
      if (writer) await writer.write(view);
      offset += view.byteLength;
      batchLen = 0;
      if (onProgress) onProgress(offset, total || offset);
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        let srcOff = 0;
        while (srcOff < value.byteLength) {
          const take = Math.min(WRITE_BATCH - batchLen, value.byteLength - srcOff);
          batchBuf.set(value.subarray(srcOff, srcOff + take), batchLen);
          batchLen += take;
          srcOff += take;
          if (batchLen >= WRITE_BATCH) {
            await flushBatch();
          }
        }
        const now = performance.now();
        if (onProgress && now - lastProgressAt > 180) {
          lastProgressAt = now;
          onProgress(offset + batchLen, total || (offset + batchLen));
        }
      }
      await flushBatch();
      if (writer) await writer.close();
    } catch (err) {
      if (writer) await writer.abort();
      throw err;
    } finally {
      FS.close(stream);
    }
    try { FS.chmod(targetPath, 0o666); } catch {}
    return { size: offset, savedBackend: writer ? writer.backend : null };
  }

  async function installFromManifest(manifestUrl, FS, targetPath, onProgress) {
    const mRes = await fetchWithRetry(manifestUrl, 3);
    const manifest = await mRes.json();
    const parts = Array.isArray(manifest.parts) ? manifest.parts : [];
    if (!parts.length) throw new Error('Manifesto de assets sem partes.');

    const baseUrl = manifestUrl.substring(0, manifestUrl.lastIndexOf('/') + 1);
    const total = Number(manifest.totalSize || parts.reduce((a, p) => a + (Number(p.size) || 0), 0));

    try { FS.unlink(targetPath); } catch {}
    const stream = FS.open(targetPath, 'w+', 0o666);
    const writer = await openBestCacheWriter(total);
    let offset = 0;

    const resolvePartUrl = (p) => {
      const u = typeof p === 'string' ? p : p.url || p.name;
      return /^https?:\/\//i.test(u) ? u : baseUrl + u;
    };

    try {
      // Pré-carrega o próximo bloco em paralelo para máxima velocidade
      let nextPromise = fetchWithRetry(resolvePartUrl(parts[0]), 3).then((r) => r.arrayBuffer());
      for (let i = 0; i < parts.length; i++) {
        const curPromise = nextPromise;
        if (i + 1 < parts.length) {
          nextPromise = fetchWithRetry(resolvePartUrl(parts[i + 1]), 3).then((r) => r.arrayBuffer());
        }
        const buf = new Uint8Array(await curPromise);
        FS.write(stream, buf, 0, buf.byteLength, offset);
        if (writer) await writer.write(buf);
        offset += buf.byteLength;
        if (onProgress) onProgress(offset, total || offset);
      }
      if (writer) await writer.close();
    } catch (err) {
      if (writer) await writer.abort();
      throw err;
    } finally {
      FS.close(stream);
    }
    try { FS.chmod(targetPath, 0o666); } catch {}
    return { size: offset, savedBackend: writer ? writer.backend : null };
  }

  async function installFromFileObject(file, FS, targetPath, onProgress) {
    try { FS.unlink(targetPath); } catch {}
    const stream = FS.open(targetPath, 'w+', 0o666);
    const writer = await openBestCacheWriter(file.size);
    let offset = 0;
    try {
      while (offset < file.size) {
        const end = Math.min(offset + MOUNT_CHUNK_SIZE, file.size);
        const buf = new Uint8Array(await file.slice(offset, end).arrayBuffer());
        FS.write(stream, buf, 0, buf.byteLength, offset);
        if (writer) await writer.write(buf);
        offset += buf.byteLength;
        if (onProgress) onProgress(offset, file.size);
        await new Promise((r) => setTimeout(r, 0));
      }
      if (writer) await writer.close();
    } catch (err) {
      if (writer) await writer.abort();
      throw err;
    } finally {
      FS.close(stream);
    }
    try { FS.chmod(targetPath, 0o666); } catch {}
    return { size: offset, savedBackend: writer ? writer.backend : null };
  }

  window.__SPACEBOUND_CACHE__ = {
    checkInstalled,
    clearCache,
    mountCachedToWasmFS,
    installFromDirectUrl,
    installFromManifest,
    installFromFileObject,
  };
})();
