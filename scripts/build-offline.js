import { readdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { hash } from "../server/auth.js";
async function walk(directory, prefix = "") {
  const files = [];
  for (const entry of await readdir(join(directory, prefix), {
    withFileTypes: true,
  })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await walk(directory, path)));
    else if (!["sw.js"].includes(path)) files.push(`/${path}`);
  }
  return files;
}
const assets = await walk("dist");
const version = hash(await readFile("dist/index.html")).slice(0, 16);
await writeFile(
  "dist/sw.js",
  `const CACHE='mmu-static-${version}';
const ASSETS=${JSON.stringify(assets)};
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('mmu-static-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
 if(request.mode==='navigate'){event.respondWith(fetch(request).catch(()=>caches.match('/index.html')));return;}
 if(ASSETS.includes(url.pathname)||url.pathname.startsWith('/uploads/'))event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}return response;})));
});\n`,
);
console.log(
  `Offline shell prepared: ${assets.length} local assets, version ${version}.`,
);
