/*!
 * SpaceBound — Cross-Origin Isolation Service Worker (Fallback automático)
 * Garante cabeçalhos COOP/COEP sobre HTTPS caso o host não os envie diretamente,
 * desbloqueando WebAssembly multi-thread em Desktop e Mobile (Android/iOS).
 */
if (typeof window === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

  self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;

    const url = new URL(req.url);
    // Só reescreve cabeçalhos de documentos/recursos da mesma origem
    if (url.origin !== self.location.origin) return;

    event.respondWith(
      fetch(req)
        .then((response) => {
          if (!response || response.status === 0 || response.type === 'opaque') {
            return response;
          }
          const headers = new Headers(response.headers);
          headers.set('Cross-Origin-Opener-Policy', 'same-origin');
          headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
          headers.set('Cross-Origin-Resource-Policy', 'same-origin');
          return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          });
        })
        .catch(() => fetch(req))
    );
  });
} else if (!window.crossOriginIsolated && window.isSecureContext && 'serviceWorker' in navigator) {
  (async () => {
    try {
      const reg = await navigator.serviceWorker.register('/coi-serviceworker.js');
      if (reg.active && !navigator.serviceWorker.controller && !sessionStorage.getItem('sb_coi_reloaded')) {
        sessionStorage.setItem('sb_coi_reloaded', '1');
        window.location.reload();
      } else if (!reg.active) {
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'activated' && !window.crossOriginIsolated && !sessionStorage.getItem('sb_coi_reloaded')) {
              sessionStorage.setItem('sb_coi_reloaded', '1');
              window.location.reload();
            }
          });
        });
      }
    } catch {}
  })();
}
