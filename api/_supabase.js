/**
 * Helper leve para Supabase Auth + PostgREST (sem dependências externas, 100% compatível com Vercel Serverless).
 * Suporta tanto as novas chaves Publishable (`sb_publishable_...`) / Secret (`sb_secret_...`)
 * quanto as chaves legadas (`SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`).
 */
export const DEFAULT_SUPABASE_URL = 'https://pcreesxwkfvknsgkmnju.supabase.co';

export function getSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    DEFAULT_SUPABASE_URL
  ).replace(/\/+$/, '');

  const publishableKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  const secretKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    '';

  return {
    url,
    publishableKey,
    anonKey: publishableKey,
    secretKey,
    serviceKey: secretKey,
  };
}

export function buildSupabaseHeaders(apiKey, { userAccessToken = '', contentType = null, prefer = null } = {}) {
  const headers = {
    apikey: apiKey,
    Accept: 'application/json',
  };
  if (userAccessToken) {
    headers.Authorization = `Bearer ${userAccessToken}`;
  } else if (apiKey && apiKey.startsWith('eyJ')) {
    // Chaves legadas JWT exigem Authorization Bearer; chaves sb_publishable_/sb_secret_ usam apenas apikey
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (contentType) headers['Content-Type'] = contentType;
  if (prefer) headers.Prefer = prefer;
  return headers;
}

export async function supabaseRest(
  pathAndQuery,
  { method = 'GET', body = undefined, prefer = undefined, useServiceKey = false, userAccessToken = '' } = {}
) {
  const { url, publishableKey, secretKey } = getSupabaseConfig();
  const apiKey = useServiceKey ? (secretKey || publishableKey) : (publishableKey || secretKey);
  if (!url || !apiKey) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Variáveis SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY (ou SUPABASE_ANON_KEY) não configuradas no Vercel.',
    };
  }

  const headers = buildSupabaseHeaders(apiKey, {
    userAccessToken: useServiceKey ? '' : userAccessToken,
    contentType: body !== undefined ? 'application/json' : null,
    prefer,
  });

  const res = await fetch(`${url}/rest/v1/${pathAndQuery.replace(/^\/+/, '')}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return {
    ok: res.ok,
    status: res.status,
    data,
    error: res.ok ? null : (typeof data === 'object' && data && data.message ? data.message : text || `HTTP ${res.status}`),
  };
}

export async function supabaseAuthFetch(endpointPath, { method = 'GET', body = undefined, userAccessToken = '' } = {}) {
  const { url, publishableKey } = getSupabaseConfig();
  if (!url || !publishableKey) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Supabase Auth não configurado (defina SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY/SUPABASE_ANON_KEY).',
    };
  }

  const headers = buildSupabaseHeaders(publishableKey, {
    userAccessToken,
    contentType: body !== undefined ? 'application/json' : null,
  });

  const res = await fetch(`${url}/auth/v1/${endpointPath.replace(/^\/+/, '')}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  const errMsg =
    typeof data === 'object' && data
      ? (data.msg || data.error_description || data.message || data.error)
      : text;

  return {
    ok: res.ok,
    status: res.status,
    data,
    error: res.ok ? null : (errMsg || `HTTP ${res.status}`),
  };
}

export function setCommonHeaders(res, cacheControl = 'no-store') {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

export function readJsonBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(String(req.body));
  } catch {
    return {};
  }
}
