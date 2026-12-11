import { readJsonBody, setCommonHeaders, supabaseAuthFetch } from '../_supabase.js';

export default async function handler(req, res) {
  setCommonHeaders(res, 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const body = readJsonBody(req);
  const email = String(body.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    res.status(400).json({ ok: false, error: 'Informe um e-mail válido.' });
    return;
  }

  const origin = req.headers.origin || (req.headers.host ? `https://${req.headers.host}` : '');
  const payload = origin ? { email, redirect_to: origin } : { email };

  const r = await supabaseAuthFetch('recover', {
    method: 'POST',
    body: payload,
  });

  if (!r.ok) {
    res.status(400).json({ ok: false, error: r.error || 'Não foi possível enviar o e-mail de recuperação.' });
    return;
  }

  res.status(200).json({
    ok: true,
    message: 'Se este e-mail estiver cadastrado, enviamos um link de redefinição de senha.',
  });
}
