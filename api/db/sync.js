import { readJsonBody, setCommonHeaders, supabaseRest } from '../_supabase.js';
import { requireAuth } from '../_auth.js';

const MAX_FILES_PER_SYNC = 48;
const MAX_B64_LENGTH = 3 * 1024 * 1024; // ~2.2 MB decodificado

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  // Rota protegida: exige sessão válida no Supabase Auth
  const session = await requireAuth(req, res);
  if (!session) return;

  const body = readJsonBody(req);
  const files = (body && typeof body.files === 'object' && body.files) ? body.files : {};
  const entries = Object.entries(files)
    .filter(([p, v]) => typeof p === 'string' && p.startsWith('/storage/') && !p.includes('..') && typeof v === 'string' && v.length <= MAX_B64_LENGTH)
    .slice(0, MAX_FILES_PER_SYNC);

  if (!entries.length) {
    res.status(200).json({ ok: true, backend: 'supabase', synced: 0 });
    return;
  }

  const nowIso = new Date().toISOString();
  const fileRows = entries.map(([fpath, b64]) => ({
    user_id: session.user.id,
    path: fpath,
    content_b64: b64,
    size_bytes: Math.floor((b64.length * 3) / 4),
    updated_at: nowIso,
  }));

  // Upsert executado com o JWT do próprio usuário -> RLS USING + WITH CHECK garante auth.uid() = user_id
  const saveFiles = await supabaseRest('sb_storage_files?on_conflict=user_id,path', {
    method: 'POST',
    userAccessToken: session.accessToken,
    body: fileRows,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });

  if (!saveFiles.ok) {
    res.status(saveFiles.status >= 400 ? saveFiles.status : 500).json({
      ok: false,
      backend: 'supabase',
      error: saveFiles.error,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    backend: 'supabase',
    synced: fileRows.length,
  });
}
