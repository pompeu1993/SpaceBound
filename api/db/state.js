import { setCommonHeaders, supabaseRest } from '../_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');

  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const [filesRes, accRes] = await Promise.all([
    supabaseRest('sb_storage_files?select=path,content_b64'),
    supabaseRest('sb_accounts?select=email,storage_dir,role'),
  ]);

  if (!filesRes.ok) {
    res.status(200).json({
      ok: false,
      backend: 'supabase',
      files: {},
      accounts: [],
      warning: filesRes.error,
    });
    return;
  }

  const files = {};
  for (const row of Array.isArray(filesRes.data) ? filesRes.data : []) {
    if (row && row.path && typeof row.content_b64 === 'string') {
      files[row.path] = row.content_b64;
    }
  }

  const accounts = (Array.isArray(accRes.data) ? accRes.data : []).map((a) => ({
    email: a.email,
    storageDir: a.storage_dir || 'player',
    role: a.role || 'player',
  }));

  res.status(200).json({
    ok: true,
    backend: 'supabase',
    files,
    accounts,
  });
}
