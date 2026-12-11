import { setCommonHeaders, supabaseRest } from '../_supabase.js';
import { requireAdmin } from '../_auth.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  // Exige admin via app_metadata.role === 'admin' (Supabase Auth) OU token administrativo de CI
  const requiredToken = process.env.ADMIN_RESET_TOKEN || '';
  const provided = req.headers['x-admin-token'] || '';
  const hasValidToken = Boolean(requiredToken && provided && provided === requiredToken);

  if (!hasValidToken) {
    const adminSession = await requireAdmin(req, res);
    if (!adminSession) return;
  }

  await Promise.all([
    supabaseRest('sb_storage_files?path=neq.__keep__', { method: 'DELETE', useServiceKey: true, prefer: 'return=minimal' }),
    supabaseRest('sb_profiles?email=neq.__keep__', { method: 'DELETE', useServiceKey: true, prefer: 'return=minimal' }),
  ]);

  res.status(200).json({ ok: true, backend: 'supabase' });
}
