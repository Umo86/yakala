const cacheName = 'yakala-static-v2';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(['/offline.html', '/mark.svg'])));
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if(event.request.mode !== 'navigate' || new URL(event.request.url).pathname !== '/') return;
  event.respondWith(fetch(event.request).catch(async () => {
    const page = await caches.match('/offline.html');
    return new Response(page.body, {headers:{'Content-Type':'text/html; charset=utf-8'}});
  }));
});
