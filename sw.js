const CACHE='between-us-v940-real';
const assets=['./','./index.html','./app.js?v=940','./cloud.js?v=940','./style.css?v=9real933','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll(assets.slice(0,5).map(url=>new Request(url,{cache:'reload'})));
 const sdk=['app','auth','firestore'].map(n=>'https://www.gstatic.com/firebasejs/11.10.0/firebase-'+n+'.js');
 await Promise.allSettled([...assets.slice(5),...sdk].map(url=>cache.add(url)));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('between-us-v')&&key!==CACHE)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(req.method!=='GET')return;
 const sdk=url.origin==='https://www.gstatic.com'&&url.pathname.startsWith('/firebasejs/11.10.0/');
 if(!sdk&&(url.origin!==location.origin||!req.url.startsWith(self.registration.scope)))return;
 e.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  try{
   const res=await fetch(req);
   if(res.ok&&(sdk||assets.some(a=>new URL(a,self.registration.scope).href===req.url)))await cache.put(req,res.clone()).catch(()=>{});
   return res;
  }catch(err){return await cache.match(req)||(req.mode==='navigate'&&await cache.match('./index.html'))||Response.error()}
 })());
});
