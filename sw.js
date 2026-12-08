'use strict';

const VERSION = 'recebimento-fresh-v8';
const LIMITE_REDE_MS = 3000;
const ARQUIVOS_ESSENCIAIS = ['./', './index.html', './manifest.json'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION).then(async cache => {
      for (const item of ARQUIVOS_ESSENCIAIS) {
        try {
          await cache.add(new Request(item, { cache: 'reload' }));
        } catch (err) {
          // Segue para não abortar instalação caso algum alias falhe
        }
      }
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(chaves =>
      Promise.all(
        chaves
          .filter(chave => chave !== VERSION)
          .map(chaveAntiga => caches.delete(chaveAntiga))
      )
    ).then(() => self.clients.claim())
  );
});

function buscarComLimite(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    let concluido = false;
    const timer = setTimeout(() => {
      if (!concluido) {
        concluido = true;
        reject(new Error('Timeout de rede no SW'));
      }
    }, timeoutMs);

    fetch(request)
      .then(res => {
        if (!concluido) {
          concluido = true;
          clearTimeout(timer);
          resolve(res);
        }
      })
      .catch(err => {
        if (!concluido) {
          concluido = true;
          clearTimeout(timer);
          reject(err);
        }
      });
  });
}

self.addEventListener('fetch', event => {
  const req = event.request;

  // Nunca intercepta POSTs nem chamadas externas (como script.google.com)
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  const ehNavegacao = req.mode === 'navigate'
    || url.pathname.endsWith('/')
    || url.pathname.endsWith('/index.html');

  if (ehNavegacao) {
    event.respondWith(
      buscarComLimite(req, LIMITE_REDE_MS)
        .then(res => {
          if (res && res.ok) {
            const copia1 = res.clone();
            const copia2 = res.clone();
            caches.open(VERSION).then(cache => {
              cache.put(req, copia1);
              cache.put('./index.html', copia2);
            }).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(VERSION);
          return (await cache.match(req))
            || (await cache.match('./index.html'))
            || (await cache.match('./'));
        })
    );
    return;
  }

  // Demais arquivos estáticos do escopo: cache primeiro
  event.respondWith(
    caches.match(req).then(emCache => {
      if (emCache) return emCache;
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copia = res.clone();
          caches.open(VERSION).then(cache => cache.put(req, copia)).catch(() => {});
        }
        return res;
      });
    })
  );
});
