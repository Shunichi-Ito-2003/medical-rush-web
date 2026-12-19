// 電波が無い所でも開けるように、画面の部品を端末にしまっておく。
// 新しい版を出す時は VERSION を上げる（上げないと、前の部品のまま動く）。
const VERSION = 'mrw-2026-12-19a';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/bank.js',
  'js/cards.js',
  'js/db.js',
  'js/detail.js',
  'js/heic.js',
  'js/heic-worker.js',
  'vendor/libheif/libheif-bundle.mjs',
  'js/images.js',
  'js/maru.js',
  'js/pack.js',
  'js/rush.js',
  'js/sound.js',
  'js/store.js',
  'js/text.js',
  'js/ui.js',
  'data/sample.json',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'sounds/best.wav', 'sounds/bgm.wav', 'sounds/bgm_fast.wav', 'sounds/count.wav', 'sounds/finish.wav',
  'sounds/go.wav', 'sounds/ng.wav', 'sounds/tick.wav',
  'sounds/ok_ryo_0.wav', 'sounds/ok_ryo_1.wav', 'sounds/ok_ryo_2.wav', 'sounds/ok_ryo_3.wav',
  'sounds/ok_ryo_4.wav', 'sounds/ok_ryo_5.wav', 'sounds/ok_ryo_6.wav', 'sounds/ok_ryo_7.wav',
  'sounds/ok_yu_0.wav', 'sounds/ok_yu_1.wav', 'sounds/ok_yu_2.wav', 'sounds/ok_yu_3.wav',
  'sounds/ok_yu_4.wav', 'sounds/ok_yu_5.wav', 'sounds/ok_yu_6.wav', 'sounds/ok_yu_7.wav',
];
const FONT_CACHE = 'mrw-fonts';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // 字（Google Fonts）は、一度取ったらしまっておく
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(FONT_CACHE).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  // ページそのものは、まず新しいものを取りにいく（電波が無ければ、しまってあるもの）
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
