// This site has no service worker. A worker left on this address by an earlier
// app (a PWA build served on the same host and port) keeps answering requests
// from its cache. When the browser checks that worker for an update it fetches
// this file, which replaces it, clears its caches, unregisters itself and
// reloads the open pages from the network.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.map(k => caches.delete(k)))
    await self.registration.unregister()
    const clients = await self.clients.matchAll({ type: 'window' })
    clients.forEach(c => c.navigate(c.url))
  })())
})
