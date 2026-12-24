// Safe Service Worker: passes through directly to network (no ERR_FAILED on offline/localhost)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
