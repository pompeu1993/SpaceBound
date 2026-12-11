import { setCommonHeaders } from '../_supabase.js';
import { authenticateRequest } from '../_auth.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const session = await authenticateRequest(req, res);
  if (!session.authenticated) {
    res.status(401).json({ ok: false, authenticated: false, user: null });
    return;
  }

  res.status(200).json({
    ok: true,
    authenticated: true,
    user: session.user,
  });
}
