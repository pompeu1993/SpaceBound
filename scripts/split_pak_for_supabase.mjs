/**
 * SpaceBound — Utilitário para particionar web/packed.pak (~860 MB) em blocos de 40 MB
 * e gerar packed_manifest.json (compatível com o limite de 50 MB do Supabase Storage Free Tier!).
 *
 * Uso:
 *   1) Apenas particionar localmente em ./pak_parts/:
 *        node scripts/split_pak_for_supabase.mjs
 *
 *   2) Particionar E enviar automaticamente para o bucket `spacebound-assets` no Supabase:
 *        (requer SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no .env)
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

async function uploadToSupabase(filePath, remoteName, contentType) {
  const url = (process.env.SUPABASE_URL || 'https://pcreesxwkfvknsgkmnju.supabase.co').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!key) {
    throw new Error('Defina SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY) no arquivo .env para enviar ao Supabase Storage.');
  }
  const data = fs.readFileSync(filePath);
  const headers = {
    apikey: key,
    'Content-Type': contentType,
    'x-upsert': 'true',
  };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${remoteName}`, {
    method: 'POST',
    headers,
    body: data,
  });
  if (!res.ok) {
    const errTxt = await res.text();
    throw new Error(`Erro upload ${remoteName}: HTTP ${res.status} - ${errTxt}`);
  }
}

async function main() {
  if (!fs.existsSync(PAK_PATH)) {
    console.error(`Arquivo não encontrado: ${PAK_PATH}`);
    process.exit(1);
  }

  const shouldUpload = process.argv.includes('--upload');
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
      console.log(`  -> ${name} (${(len / (1024 * 1024)).toFixed(1)} MB)`);
      if (shouldUpload) {
        await uploadToSupabase(partPath, name, 'application/octet-stream');
        console.log(`     [Supabase Storage] Enviado: ${BUCKET}/${name}`);
      }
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
  console.log(`[SpaceBound] Manifesto gerado em: ${manifestPath}`);

  if (shouldUpload) {
    await uploadToSupabase(manifestPath, 'packed_manifest.json', 'application/json');
    const url = (process.env.SUPABASE_URL || 'https://pcreesxwkfvknsgkmnju.supabase.co').replace(/\/+$/, '');
    console.log('\n[SUCESSO] Configure no Vercel:');
    console.log(`PACKED_PAK_MANIFEST_URL=${url}/storage/v1/object/public/${BUCKET}/packed_manifest.json`);
  }
}

main().catch((err) => {
  console.error('[ERRO]', err.message || err);
  process.exit(1);
});
