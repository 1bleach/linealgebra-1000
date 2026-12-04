/* 离线与二次加载加速：外壳走网络优先+缓存兜底，数据走缓存优先+后台更新 */
const CACHE = "yykf-v2";
const PREFIX = "/linealgebra-1000/anime/";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.indexOf(PREFIX) !== 0) return;
  if (url.pathname.indexOf("/app/") !== -1) return; // APK 走 Range，交给浏览器

  if (url.pathname.indexOf("/data/") !== -1) {
    // 数据：先用缓存，后台顺手刷新
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(req);
        const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
        return hit || net;
      })
    );
    return;
  }

  // 外壳（html/js/css/图标）：网络优先，断网或超时才用缓存
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      try {
        const r = await fetch(req);
        if (r.ok) c.put(req, r.clone());
        return r;
      } catch (err) {
        const hit = await c.match(req);
        if (hit) return hit;
        throw err;
      }
    })
  );
});
