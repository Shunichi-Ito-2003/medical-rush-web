// 電波が無い所でも開けるように、画面の部品を端末にしまっておく。
// 新しい版を出す時は VERSION を上げる（上げないと、前の部品のまま動く）。
const VERSION = 'mrw-2026-12-20a';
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
  'js/review.js',
  'js/rush.js',
  'js/sound.js',
  'js/store.js',
  'js/terms.js',
  'js/text.js',
  'js/ui.js',
  'data/sample.json',
  // 用語ページ（App Store 版と同じ中身）
  'terms/Terms.json',
  'terms/fig_08da42c9.png',
  'terms/fig_1670a486.png',
  'terms/fig_3caf4211.png',
  'terms/fig_3e4b1af8.png',
  'terms/fig_474a2de2.png',
  'terms/fig_51db95ab.png',
  'terms/fig_746f27c0.png',
  'terms/fig_807ba6c1.png',
  'terms/fig_883297ba.png',
  'terms/fig_910ba876.png',
  'terms/fig_9a37bf9d.png',
  'terms/fig_9bd74c55.png',
  'terms/fig_ada9ff0a.png',
  'terms/fig_b6d73b59.png',
  'terms/fig_bd4c29de.png',
  'terms/fig_bf99e4f1.png',
  'terms/fig_bfc7117f.png',
  'terms/fig_c10d2188.png',
  'terms/fig_cdb3bbdd.png',
  'terms/fig_da380cce.png',
  'terms/fig_e4a53c76.png',
  'terms/fig_ebfc43b3.png',
  'terms/fig_ecb23f1a.png',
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
