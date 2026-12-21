/* 共盈场景 App 轻底座 —— 存储 / 转义 / 日期 / 合规脚注 / toast
 * 源文件：shared/app-kit/app-kit.js，改动后需同步到所有场景 App 拷贝。
 * 只放两个以上 App 会复用的薄工具；业务逻辑与分配参数不放在这里。
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(root);
  else root.CGAppKit = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var DEFAULT_COMPLIANCE = '本原型仅演示贡献记录，所有数字为预演（税前），不承诺收益；贡献不可交易；不涉及任何支付或资金。';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createStore(prefix) {
    if (!prefix || typeof prefix !== 'string') {
      throw new Error('CGAppKit.createStore 需要显式 storage 前缀');
    }
    function keyOf(key) { return prefix + key; }

    function read(key, fallback) {
      try {
        var raw = root.localStorage && root.localStorage.getItem(keyOf(key));
        if (raw == null) return fallback;
        return JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    }

    function write(key, value) {
      try {
        root.localStorage && root.localStorage.setItem(keyOf(key), JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    }

    function remove(key) {
      try {
        root.localStorage && root.localStorage.removeItem(keyOf(key));
      } catch (e) { /* 忽略存储不可用 */ }
    }

    return { prefix: prefix, keyOf: keyOf, read: read, write: write, remove: remove };
  }

  function fmtDate(ts) {
    var d = ts instanceof Date ? ts : new Date(ts);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var diff = now.getTime() - d.getTime();
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return m + '月' + day + '日';
  }

  function complianceFooter(text) {
    return '<p class="cg-compliance"><strong>原型声明：</strong>' + esc(text || DEFAULT_COMPLIANCE) + '</p>';
  }

  var toastTimer = null;
  function toast(message) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('toast') || document.getElementById('cg-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cg-toast';
      el.className = 'cg-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  return {
    DEFAULT_COMPLIANCE: DEFAULT_COMPLIANCE,
    esc: esc,
    createStore: createStore,
    fmtDate: fmtDate,
    complianceFooter: complianceFooter,
    toast: toast
  };
});
