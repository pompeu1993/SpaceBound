import { readJsonBody, setCommonHeaders, supabaseAuthFetch, supabaseRest } from '../_supabase.js';
import { setAuthCookies, formatPublicUser } from '../_auth.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const body = readJsonBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    res.status(400).json({ ok: false, error: 'Informe e-mail e senha.' });
    return;
  }

  const authRes = await supabaseAuthFetch('token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });

  if (!authRes.ok || !authRes.data || !authRes.data.access_token) {
    const rawErr = String(authRes.error || '');
    const friendly = /invalid login credentials/i.test(rawErr)
      ? 'E-mail ou senha incorretos.'
      : (/email not confirmed/i.test(rawErr)
        ? 'Confirme seu e-mail antes de entrar (verifique sua caixa de entrada).'
        : (rawErr || 'Não foi possível entrar.'));
    res.status(401).json({ ok: false, error: friendly });
    return;
  }

  setAuthCookies(req, res, authRes.data);
  const user = formatPublicUser(authRes.data.user);

  // Garante perfil sincronizado respeitando RLS (usa o próprio token do usuário)
  if (user && user.id) {
    await supabaseRest('sb_profiles?on_conflict=user_id', {
      method: 'POST',
      userAccessToken: authRes.data.access_token,
      prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{
        user_id: user.id,
        email: user.email,
        updated_at: new Date().toISOString(),
      }],
    });
  }

  res.status(200).json({
    ok: true,
    authenticated: true,
    user,
  });
}
