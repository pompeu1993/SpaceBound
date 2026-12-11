/**
 * SpaceBound — Utilitário para particionar web/packed.pak (~860 MB) em blocos de 40 MB
 * e enviar para o bucket `spacebound-assets` no Supabase Storage (compatível com limite 50 MB).
 *
 * Uso:
 *   1) Apenas particionar localmente em ./pak_parts/:
 *        node scripts/split_pak_for_supabase.mjs
 *   2) Enviar partes já geradas em ./pak_parts/ (3 uploads em paralelo + retry automático):
 *        node scripts/split_pak_for_supabase.mjs --upload-only
 *   3) Particionar e enviar tudo de uma vez:
 *        node scripts/split_pak_for_supabase.mjs --upload
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PAK_PATH = path.join(ROOT, 'web', 'packed.pak');
const OUT_DIR = path.join(ROOT, 'pak_parts');
const CHUNK_SIZE = 40 * 1024 * 1024; // 40 MB por parte (< 50 MB do Supabase Free Tier)
const BUCKET = 'spacebound-assets';

function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const eq = line.indexOf('=');
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}
loadDotEnv();

async function uploadToSupabase(filePath, remoteName, contentType, retries = 3) {
  const url = (process.env.SUPABASE_URL || 'https://pcreesxwkfvknsgkmnju.supabase.co').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!key) {
    throw new Error('Defina SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) no arquivo .env.');
  }
  const data = fs.readFileSync(filePath);
  const headers = {
    apikey: key,
    'Content-Type': contentType,
    'x-upsert': 'true',
    'cache-control': '31536000',
  };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${remoteName}`, {
        method: 'POST',
        headers,
        body: data,
      });
      if (!res.ok) {
        const errTxt = await res.text();
        throw new Error(`HTTP ${res.status} - ${errTxt}`);
      }
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        console.warn(`  [Retry ${attempt}/${retries}] ${remoteName}: ${err.message}`);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  throw new Error(`Erro upload ${remoteName}: ${lastErr && lastErr.message ? lastErr.message : lastErr}`);
}

function splitLocally() {
  if (!fs.existsSync(PAK_PATH)) {
    console.error(`Arquivo não encontrado: ${PAK_PATH}`);
    process.exit(1);
  }
  const totalSize = fs.statSync(PAK_PATH).size;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`[SpaceBound] Particionando packed.pak (${(totalSize / (1024 * 1024)).toFixed(1)} MB) em blocos de 40 MB...`);
  const fd = fs.openSync(PAK_PATH, 'r');
  const parts = [];
  let offset = 0;
  let index = 0;
  try {
    while (offset < totalSize) {
      const len = Math.min(CHUNK_SIZE, totalSize - offset);
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(fd, buf, 0, len, offset);
      const name = `packed.part${String(index).padStart(3, '0')}`;
      const partPath = path.join(OUT_DIR, name);
      fs.writeFileSync(partPath, buf);
      parts.push({ name, size: len });
      offset += len;
      index++;
    }
  } finally {
    fs.closeSync(fd);
  }
  const manifest = {
    game: 'SpaceBound',
    version: 'v18',
    filename: 'packed.pak',
    totalSize,
    chunkSize: CHUNK_SIZE,
    parts,
  };
  const manifestPath = path.join(OUT_DIR, 'packed_manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`[SpaceBound] ${parts.length} partes + packed_manifest.json gerados em ${OUT_DIR}`);
  return manifest;
}

async function uploadAllParts() {
  const manifestPath = path.join(OUT_DIR, 'packed_manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Manifesto não encontrado em ${manifestPath}. Execute sem --upload-only primeiro.`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const parts = manifest.parts || [];
  const concurrency = 3;
  let nextIdx = 0;
  let completed = 0;

  console.log(`[SpaceBound] Enviando ${parts.length} partes (${(manifest.totalSize / (1024 * 1024)).toFixed(1)} MB) para Supabase Storage (${BUCKET})...`);

  async function worker() {
    while (nextIdx < parts.length) {
      const idx = nextIdx++;
      const p = parts[idx];
      const partPath = path.join(OUT_DIR, p.name);
      await uploadToSupabase(partPath, p.name, 'application/octet-stream', 3);
      completed++;
      console.log(`  [${completed}/${parts.length}] Enviado ${p.name} (${(p.size / (1024 * 1024)).toFixed(1)} MB)`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, parts.length) }, () => worker()));
  await uploadToSupabase(manifestPath, 'packed_manifest.json', 'application/json', 3);

  const url = (process.env.SUPABASE_URL || 'https://pcreesxwkfvknsgkmnju.supabase.co').replace(/\/+$/, '');
  console.log(`[SUCESSO] packed_manifest.json enviado! URL pública: ${url}/storage/v1/object/public/${BUCKET}/packed_manifest.json`);
}

async function main() {
  const uploadOnly = process.argv.includes('--upload-only');
  const shouldUpload = uploadOnly || process.argv.includes('--upload');
  if (!uploadOnly) {
    splitLocally();
  }
  if (shouldUpload) {
    await uploadAllParts();
  }
}

main().catch((err) => {
  console.error('[ERRO]', err.message || err);
  process.exit(1);
});
