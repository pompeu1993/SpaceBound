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

  if (!email || !email.includes('@')) {
    res.status(400).json({ ok: false, error: 'Informe um e-mail válido.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ ok: false, error: 'A senha precisa ter pelo menos 6 caracteres.' });
    return;
  }

  const authRes = await supabaseAuthFetch('signup', {
    method: 'POST',
    body: { email, password },
  });

  if (!authRes.ok || !authRes.data) {
    const rawErr = String(authRes.error || '');
    const friendly = /already registered|already exists/i.test(rawErr)
      ? 'Este e-mail já está cadastrado. Tente fazer login.'
      : (rawErr || 'Não foi possível criar a conta.');
    res.status(400).json({ ok: false, error: friendly });
    return;
  }

  const session = authRes.data.access_token ? authRes.data : null;
  const userObj = authRes.data.user || (authRes.data.id ? authRes.data : null);

  if (session) {
    setAuthCookies(req, res, session);
    const user = formatPublicUser(userObj);
    if (user && user.id) {
      await supabaseRest('sb_profiles?on_conflict=user_id', {
        method: 'POST',
        userAccessToken: session.access_token,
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
      emailConfirmationRequired: false,
      user,
    });
    return;
  }

  res.status(200).json({
    ok: true,
    authenticated: false,
    emailConfirmationRequired: true,
    message: 'Conta criada! Verifique seu e-mail para confirmar o cadastro antes de entrar.',
  });
}
