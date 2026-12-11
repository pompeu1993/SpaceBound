import { setCommonHeaders, supabaseAuthFetch } from '../_supabase.js';
import { clearAuthCookies, parseCookies } from '../_auth.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  // Revoga o token de acesso ativo no servidor Supabase antes de limpar os cookies
  const cookies = parseCookies(req);
  const accessToken = cookies.sb_access_token || '';
  if (accessToken) {
    await supabaseAuthFetch('logout', { method: 'POST', userAccessToken: accessToken }).catch(() => {});
  }

  clearAuthCookies(req, res);
  res.status(200).json({ ok: true, authenticated: false });
}
