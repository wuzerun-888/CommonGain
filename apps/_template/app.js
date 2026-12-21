/* 场景 App 模板：只保留最小骨架，复制后按 docs/architecture/应用架构.md 开发 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var store = kit.createStore(cfg.storagePrefix);

  function render() {
    var root = document.getElementById('app');
    var name = kit.esc(cfg.name);
    root.innerHTML =
      '<header class="topbar"><div class="brand"><span class="brand-mark">共</span>' + name + '</div></header>' +
      '<main class="page">' +
        '<section class="hero"><h1>' + kit.esc(cfg.tagline) + '</h1>' +
        '<p>这是模板骨架：把种子数据、页面与交互替换成你的单点闭环。</p></section>' +
        '<section class="card" style="padding:16px;margin-top:14px">' +
          '<p class="muted">存储前缀：<code>' + kit.esc(cfg.storagePrefix) + '</code>。' +
          '已读写测试：' + (store.write('boot', true) ? '正常' : '不可用（无痕模式可忽略）') + '</p>' +
        '</section>' +
        kit.complianceFooter(cfg.compliance) +
      '</main>';
  }

  render();
})();
