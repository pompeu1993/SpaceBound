import { setCommonHeaders, supabaseRest } from '../_supabase.js';
import { requireAuth } from '../_auth.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');

  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  // Rota protegida: exige sessão válida no Supabase Auth
  const session = await requireAuth(req, res);
  if (!session) return;

  // Consulta executada com o JWT do próprio usuário -> RLS garante isolamento total (auth.uid() = user_id)
  const [filesRes, profileRes] = await Promise.all([
    supabaseRest('sb_storage_files?select=path,content_b64', {
      userAccessToken: session.accessToken,
    }),
    supabaseRest('sb_profiles?select=email,storage_dir', {
      userAccessToken: session.accessToken,
    }),
  ]);

  if (!filesRes.ok) {
    res.status(filesRes.status >= 400 ? filesRes.status : 500).json({
      ok: false,
      backend: 'supabase',
      files: {},
      accounts: [],
      error: filesRes.error,
    });
    return;
  }

  const files = {};
  for (const row of Array.isArray(filesRes.data) ? filesRes.data : []) {
    if (row && row.path && typeof row.content_b64 === 'string') {
      files[row.path] = row.content_b64;
    }
  }

  const accounts = (Array.isArray(profileRes.data) ? profileRes.data : []).map((p) => ({
    email: p.email,
    storageDir: p.storage_dir || 'player',
  }));

  res.status(200).json({
    ok: true,
    backend: 'supabase',
    user: session.user,
    files,
    accounts,
  });
}
