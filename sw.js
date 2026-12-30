const key='relaxify-v16'
self.oninstall=e=>e.waitUntil(caches.open(key).then(c=>c.addAll(['/','/icon.png','/icons.js','/app.js','/features.js','/style.css','/features.css','/tags.js','/scene.svg','/cat.svg','/logo.svg','/app.webmanifest'])).then(()=>self.skipWaiting()))
self.onactivate=e=>e.waitUntil(Promise.all([self.clients.claim(),caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('relaxify-v')&&k!==key).map(k=>caches.delete(k))))]))
self.onfetch=e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).pathname.startsWith('/api/')||new URL(e.request.url).origin!==location.origin)return
 e.respondWith(caches.open(key).then(async c=>(await c.match(e.request.mode==='navigate'?'/':e.request))||fetch(e.request)))
}
