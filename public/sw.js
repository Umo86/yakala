const cacheName = 'yakala-static-v3';
// The connected app keeps its last page, so saved collection codes open without signal.
const app = new URL(self.location).searchParams.has('app');
async function keepPage(response) {
  const cache = await caches.open(cacheName), html = await response.clone().text();
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g));
  for(const file of files) if(!await cache.match(file)) await cache.add(file);
  for(const old of await cache.keys()) {
    const path = new URL(old.url).pathname;
    if(path.startsWith('/_next/') && !files.has(path)) await cache.delete(old);
  }
  await cache.put('/', response);
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  await cache.addAll(['/offline.html', '/mark.svg']);
  if(app) await keepPage(await fetch('/', {cache:'no-cache'}));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for(const name of await caches.keys()) if(name.startsWith('yakala-static-') && name !== cacheName) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if(event.request.method !== 'GET' || url.origin !== location.origin) return;
  if(app && url.pathname.startsWith('/_next/static/')) {
    event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request)));
    return;
  }
  if(event.request.mode !== 'navigate' || url.pathname !== '/') return;
  event.respondWith(fetch(event.request).then(response => {
    if(app && response.ok) event.waitUntil(keepPage(response.clone()).catch(() => {}));
    return response;
  }).catch(async () => {
    const page = (app && await caches.match('/')) || await caches.match('/offline.html');
    return new Response(page.body, {headers:{'Content-Type':'text/html; charset=utf-8'}});
  }));
});
self.addEventListener('push', event => event.waitUntil((async () => {
  // The push itself is empty. The wording comes from Yakala, in the customer's language.
  let list = [];
  try {
    const response = await fetch('/api/private/alerts', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'});
    if(response.ok) list = await response.json();
  } catch {}
  if(!list.length) list = [{id:0, title:'Yakala', body:''}];
  for(const n of list.reverse()) await self.registration.showNotification(n.title, {
    body:n.body, tag:'yakala-' + n.id, icon:'/192.png', badge:'/192.png', data:{url: n.deal ? '/#deal/' + n.deal : '/#alerts'}
  });
  for(const page of await self.clients.matchAll({type:'window'})) page.postMessage('notice');
})()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data.url;
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({type:'window'});
    if(!page) return self.clients.openWindow(url);
    await page.focus();
    return page.navigate(url);
  })());
});
