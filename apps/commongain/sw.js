/* 共盈 · Service Worker（网页版离线缓存）
 * 只缓存同源静态壳文件；/v1/ 与 /healthz 等接口请求一律直连网络，不缓存。
 * 发布新版静态资源时把 CACHE 版本号 +1 即可让旧缓存淘汰。
 */
'use strict';

var CACHE = 'cg-shell-v1';
var SHELL = [
  './',
  './index.html',
  './styles.css',
  './app-kit.css',
  './app.config.js',
  './app-kit.js',
  './common-gain.js',
  './seed.js',
  './media-store.js',
  './cloud.js',
  './app.js',
  './manifest.webmanifest',
  './icon.svg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/v1/') === 0 || url.pathname === '/healthz') return;

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return null; });
      if (cached) return cached;
      return network.then(function (res) {
        if (res) return res;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return new Response('离线且无缓存', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      });
    })
  );
});