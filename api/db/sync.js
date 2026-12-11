import { setCommonHeaders, supabaseRest } from '../_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const files = (body && typeof body.files === 'object' && body.files) ? body.files : {};
  const entries = Object.entries(files).filter(([p, v]) => typeof p === 'string' && p.startsWith('/storage/') && typeof v === 'string');

  if (!entries.length) {
    res.status(200).json({ ok: true, backend: 'supabase', synced: 0 });
    return;
  }

  const nowIso = new Date().toISOString();
  const fileRows = [];
  const accountRows = [];

  for (const [fpath, b64] of entries) {
    const sizeBytes = Math.floor((b64.length * 3) / 4);
    fileRows.push({
      path: fpath,
      content_b64: b64,
      size_bytes: sizeBytes,
      updated_at: nowIso,
    });

    if (fpath === '/storage/accounts_db.json') {
      try {
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        const accJson = JSON.parse(decoded);
        for (const [email, info] of Object.entries(accJson.accounts || {})) {
          const cleanEmail = String(email || '').trim().toLowerCase();
          if (!cleanEmail) continue;
          accountRows.push({
            email: cleanEmail,
            password_hash: String(info.passwordHash || ''),
            storage_dir: String(info.storageDir || 'player'),
            role: cleanEmail === 'admin@teste.com' ? 'admin' : 'player',
            updated_at: nowIso,
          });
        }
      } catch {}
    }
  }

  const saveFiles = await supabaseRest('sb_storage_files?on_conflict=path', {
    method: 'POST',
    body: fileRows,
    prefer: 'resolution=merge-duplicates,return=minimal',
  });

  if (!saveFiles.ok) {
    res.status(500).json({ ok: false, backend: 'supabase', error: saveFiles.error });
    return;
  }

  if (accountRows.length) {
    await supabaseRest('sb_accounts?on_conflict=email', {
      method: 'POST',
      body: accountRows,
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }

  res.status(200).json({
    ok: true,
    backend: 'supabase',
    synced: fileRows.length,
    accountsSynced: accountRows.length,
  });
}
