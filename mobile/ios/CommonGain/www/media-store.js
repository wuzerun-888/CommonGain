/* 共盈 · 本机图片存储（IndexedDB）
 * 图片以 data URL 形式存 IndexedDB，不再塞进 localStorage 的 cg_app_state，避免 5MB 配额被几张图撑爆。
 * 存储不可用（隐私模式 / 老 WebView / 测试环境）时 put 返回 false，调用方回退为内联 data URL。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.CGMediaStore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DB_NAME = 'cg_media';
  var DB_VERSION = 1;
  var STORE_NAME = 'images';
  var dbPromise = null;

  function idb() {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
    } catch (e) {
      return null;
    }
  }

  function available() {
    return !!idb();
  }

  function open() {
    if (dbPromise) return dbPromise;
    var engine = idb();
    if (!engine) return Promise.reject(new Error('indexedDB unavailable'));
    dbPromise = new Promise(function (resolve, reject) {
      try {
        var req = engine.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames || !db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { dbPromise = null; reject(req.error || new Error('indexedDB open failed')); };
      } catch (e) {
        dbPromise = null;
        reject(e);
      }
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE_NAME, mode);
        var store = t.objectStore(STORE_NAME);
        var out;
        try { out = fn(store); } catch (e) { reject(e); return; }
        t.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        t.onerror = function () { reject(t.error || new Error('indexedDB tx failed')); };
        t.onabort = function () { reject(t.error || new Error('indexedDB tx aborted')); };
      });
    });
  }

  function put(id, dataUrl) {
    return tx('readwrite', function (store) { store.put(String(dataUrl), String(id)); return { result: true }; })
      .then(function () { return true; }, function () { return false; });
  }

  function get(id) {
    return tx('readonly', function (store) { return store.get(String(id)); })
      .then(function (v) { return v == null ? null : String(v); }, function () { return null; });
  }

  function del(id) {
    return tx('readwrite', function (store) { store.delete(String(id)); return { result: true }; })
      .then(function () { return true; }, function () { return false; });
  }

  /* 渲染后把带 data-media-id 的 <img> 补上 src */
  function hydrate(rootEl) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function' || !available()) return;
    var nodes = rootEl.querySelectorAll('img[data-media-id]');
    for (var i = 0; i < nodes.length; i++) {
      (function (img) {
        if (img.getAttribute('data-hydrated') === '1') return;
        img.setAttribute('data-hydrated', '1');
        var mid = img.getAttribute('data-media-id');
        get(mid).then(function (src) {
          if (src) img.setAttribute('src', src);
          else img.setAttribute('data-missing', '1');
        });
      })(nodes[i]);
    }
  }

  return { DB_NAME: DB_NAME, STORE_NAME: STORE_NAME, available: available, put: put, get: get, del: del, hydrate: hydrate };
});