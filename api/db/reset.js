import { setCommonHeaders, supabaseRest } from '../_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const requiredToken = process.env.ADMIN_RESET_TOKEN || '';
  const provided = req.headers['x-admin-token'] || '';
  if (!requiredToken || provided !== requiredToken) {
    res.status(403).json({ ok: false, error: 'Token administrativo obrigatório para reset em produção.' });
    return;
  }

  await Promise.all([
    supabaseRest('sb_storage_files?path=neq.__keep__', { method: 'DELETE', prefer: 'return=minimal' }),
    supabaseRest('sb_accounts?email=neq.__keep__', { method: 'DELETE', prefer: 'return=minimal' }),
  ]);

  res.status(200).json({ ok: true, backend: 'supabase' });
}
