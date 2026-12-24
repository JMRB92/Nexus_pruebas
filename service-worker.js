/* NEXUS pruebas — caché únicamente de imágenes y recursos gráficos. */
const CACHE='nexus-art-v116-pruebas-scope';
const APP_SCOPE=new URL(self.registration.scope);
self.addEventListener('install',event=>{self.skipWaiting();});
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==APP_SCOPE.origin||!url.pathname.startsWith(APP_SCOPE.pathname)||!url.pathname.includes('/assets/'))return;
  event.respondWith((async()=>{
    let cache=null;
    try{
      cache=await caches.open(CACHE);
      const hit=await cache.match(event.request);
      if(hit)return hit;
    }catch(error){
      console.warn('La caché de imágenes no está disponible; se utiliza la red.',error);
      cache=null;
    }
    const response=await fetch(event.request);
    if(cache&&response.ok){
      const writing=cache.put(event.request,response.clone()).catch(error=>
        console.warn('No se pudo guardar una imagen en caché',error));
      if(typeof event.waitUntil==='function')event.waitUntil(writing);
    }
    return response;
  })());
});
