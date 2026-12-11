/**
 * Helper leve para Supabase PostgREST (sem dependências externas, 100% compatível com Vercel Serverless).
 */
export const DEFAULT_SUPABASE_URL = 'https://pcreesxwkfvknsgkmnju.supabase.co';

export function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return { url, anonKey, serviceKey };
}

export async function supabaseRest(pathAndQuery, { method = 'GET', body = undefined, prefer = undefined, useServiceKey = true } = {}) {
  const { url, anonKey, serviceKey } = getSupabaseConfig();
  const apiKey = (useServiceKey && serviceKey) ? serviceKey : anonKey;
  if (!url || !apiKey) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas no Vercel.',
    };
  }

  const headers = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (prefer) {
    headers.Prefer = prefer;
  }

  const res = await fetch(`${url}/rest/v1/${pathAndQuery.replace(/^\/+/, '')}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return {
    ok: res.ok,
    status: res.status,
    data,
    error: res.ok ? null : (typeof data === 'object' && data && data.message ? data.message : text || `HTTP ${res.status}`),
  };
}

export function setCommonHeaders(res, cacheControl = 'no-store') {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}
