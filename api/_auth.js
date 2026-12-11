/**
 * SpaceBound — Middleware de Autenticação e Rotas Protegidas (Supabase Auth)
 *
 * - Usa cookies HttpOnly (sb_access_token, sb_refresh_token) com SameSite=Lax e Secure em HTTPS.
 * - Valida o JWT diretamente no servidor Supabase Auth (GET /auth/v1/user), compatível com
 *   JWTs Assimétricos (ES256/RS256) e Legados (HS256), rejeitando sessões revogadas.
 * - Atualiza automaticamente o token expirado via refresh_token quando disponível.
 * - Autorização admin verifica exclusivamente app_metadata.role === 'admin' (NUNCA user_metadata!).
 */
import { supabaseAuthFetch } from './_supabase.js';

const ACCESS_COOKIE = 'sb_access_token';
const REFRESH_COOKIE = 'sb_refresh_token';

export function parseCookies(req) {
  const out = {};
  const header = (req && req.headers && req.headers.cookie) || '';
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = (req && req.headers && (req.headers['x-forwarded-proto'] || '')) || '';
  return proto.includes('https') || Boolean(process.env.VERCEL);
}

function buildCookie(name, value, { maxAge, secure }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function setAuthCookies(req, res, session) {
  if (!session || !session.access_token) return;
  const secure = isHttpsRequest(req);
  const accessMaxAge = Math.max(60, Math.min(3600, Number(session.expires_in) || 3600));
  const refreshMaxAge = 60 * 60 * 24 * 30; // 30 dias
  const cookies = [
    buildCookie(ACCESS_COOKIE, session.access_token, { maxAge: accessMaxAge, secure }),
  ];
  if (session.refresh_token) {
    cookies.push(buildCookie(REFRESH_COOKIE, session.refresh_token, { maxAge: refreshMaxAge, secure }));
  }
  res.setHeader('Set-Cookie', cookies);
}

export function clearAuthCookies(req, res) {
  const secure = isHttpsRequest(req);
  res.setHeader('Set-Cookie', [
    buildCookie(ACCESS_COOKIE, '', { maxAge: 0, secure }),
    buildCookie(REFRESH_COOKIE, '', { maxAge: 0, secure }),
  ]);
}

export function formatPublicUser(user) {
  if (!user || !user.id) return null;
  const appMeta = (user.app_metadata && typeof user.app_metadata === 'object') ? user.app_metadata : {};
  const isAdmin = appMeta.role === 'admin' || appMeta.is_admin === true;
  return {
    id: user.id,
    email: user.email || '',
    isAdmin,
  };
}

/**
 * Valida a sessão do usuário em rotas protegidas (Bearer header ou HttpOnly cookies).
 * Faz refresh automático caso o access_token tenha expirado e exista refresh_token válido.
 */
export async function authenticateRequest(req, res) {
  const authHeader = (req && req.headers && req.headers.authorization) || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(req);
  let accessToken = bearer || cookies[ACCESS_COOKIE] || '';
  const refreshToken = cookies[REFRESH_COOKIE] || '';

  if (accessToken) {
    const userRes = await supabaseAuthFetch('user', { method: 'GET', userAccessToken: accessToken });
    if (userRes.ok && userRes.data && userRes.data.id) {
      return {
        authenticated: true,
        user: formatPublicUser(userRes.data),
        rawUser: userRes.data,
        accessToken,
      };
    }
  }

  // Access token ausente ou expirado -> tenta renovar via refresh_token HttpOnly
  if (refreshToken) {
    const refRes = await supabaseAuthFetch('token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: refreshToken },
    });
    if (refRes.ok && refRes.data && refRes.data.access_token && refRes.data.user) {
      setAuthCookies(req, res, refRes.data);
      return {
        authenticated: true,
        user: formatPublicUser(refRes.data.user),
        rawUser: refRes.data.user,
        accessToken: refRes.data.access_token,
      };
    }
    clearAuthCookies(req, res);
  }

  return { authenticated: false, user: null, rawUser: null, accessToken: '' };
}

export async function requireAuth(req, res) {
  const session = await authenticateRequest(req, res);
  if (!session.authenticated) {
    res.status(401).json({
      ok: false,
      error: 'Autenticação obrigatória. Faça login para continuar.',
    });
    return null;
  }
  return session;
}

export async function requireAdmin(req, res) {
  const session = await requireAuth(req, res);
  if (!session) return null;
  if (!session.user.isAdmin) {
    res.status(403).json({
      ok: false,
      error: 'Acesso negado: permissão de administrador (app_metadata.role = "admin") obrigatória.',
    });
    return null;
  }
  return session;
}
