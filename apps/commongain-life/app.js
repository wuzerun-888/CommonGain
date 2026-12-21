/* 共盈生活 · 身边小店共建推荐（原型）
 * 单点闭环：小店被看见 → 共建者分享真实体验 → 邻居验证有用 → 贡献被记录
 * 不涉及支付、下单、配送、钱包、返利与邀请层级奖励。
 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var seed = window.CG_LIFE_SEED;
  var store = kit.createStore(cfg.storagePrefix);

  var KEYS = {
    profile: 'profile_v1',
    exps: 'experiences_v1',
    useful: 'useful_v1',
    contrib: 'contributions_v1'
  };

  var BASE_NOW = Date.now();
  var state = { tab: 'home', category: '全部', sort: 'latest', sheet: null };
  var profile = store.read(KEYS.profile, null) || { name: '我', joinedAt: BASE_NOW };
  var userExps = store.read(KEYS.exps, []);
  var usefulSet = store.read(KEYS.useful, []);
  var contributions = store.read(KEYS.contrib, []);
  if (!Array.isArray(userExps)) userExps = [];
  if (!Array.isArray(usefulSet)) usefulSet = [];
  if (!Array.isArray(contributions)) contributions = [];

  function esc(v) { return kit.esc(v); }

  function shopById(id) {
    for (var i = 0; i < seed.shops.length; i++) {
      if (seed.shops[i].id === id) return seed.shops[i];
    }
    return null;
  }

  function allExperiences() {
    var seeded = seed.experiences.map(function (e) {
      return {
        id: e.id, shopId: e.shopId, author: e.author, text: e.text,
        tags: e.tags || [], verified: e.verified !== false,
        baseUseful: e.baseUseful || 0, ts: BASE_NOW - (e.hoursAgo || 0) * 3600000
      };
    });
    return userExps.concat(seeded);
  }

  function expById(id) {
    var list = allExperiences();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function usefulCount(exp) {
    return (exp.baseUseful || 0) + (usefulSet.indexOf(exp.id) >= 0 ? 1 : 0);
  }

  function experiencesOfShop(shopId) {
    return allExperiences()
      .filter(function (e) { return e.shopId === shopId; })
      .sort(function (a, b) { return b.ts - a.ts; });
  }

  function shopStats(shopId) {
    var list = experiencesOfShop(shopId);
    var useful = 0;
    list.forEach(function (e) { useful += usefulCount(e); });
    return { count: list.length, useful: useful };
  }

  function score() {
    return contributions.reduce(function (sum, c) { return sum + (c.points || 0); }, 0);
  }

  function countBy(type) {
    return contributions.filter(function (c) { return c.type === type; }).length;
  }

  function addContribution(type, title, points, refId) {
    contributions.unshift({ id: 'c' + Date.now() + Math.floor(Math.random() * 1000), type: type, title: title, points: points, refId: refId || '', ts: Date.now() });
    store.write(KEYS.contrib, contributions);
  }

  /* ---------- 通用片段 ---------- */

  function topbar() {
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">共</span>' + esc(cfg.name) + '</div>' +
      '<span class="proto-badge">原型 · 本地演示</span>' +
      '</header>';
  }

  var ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
    feed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    contrib: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M5 8h14M5 16h14"/><circle cx="12" cy="8" r="2"/><circle cx="12" cy="16" r="2"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>'
  };

  var TABS = [
    { id: 'home', label: '首页' },
    { id: 'feed', label: '体验' },
    { id: 'contrib', label: '贡献' },
    { id: 'me', label: '我的' }
  ];

  function bottomNav() {
    return '<nav class="bottom-nav" aria-label="主导航">' + TABS.map(function (t) {
      return '<button class="nav-btn' + (state.tab === t.id ? ' active' : '') + '" data-action="nav" data-tab="' + t.id + '">' +
        ICONS[t.id] + '<span>' + t.label + '</span></button>';
    }).join('') + '</nav>';
  }

  function shopCard(shop) {
    var st = shopStats(shop.id);
    return '<article class="card shop-card" data-action="open-shop" data-id="' + esc(shop.id) + '">' +
      '<div class="shop-avatar" style="background:' + esc(shop.color) + '">' + esc(shop.name.slice(0, 1)) + '</div>' +
      '<div class="shop-main">' +
        '<div class="shop-name">' + esc(shop.name) + '</div>' +
        '<div class="shop-meta">' + esc(shop.category) + ' · ' + esc(shop.owner) + ' · ' + esc(shop.address) + '</div>' +
        '<div class="shop-tags">' +
          shop.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
          '<span class="tag orange">招牌：' + esc(shop.signature) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="shop-side"><strong>' + st.useful + '</strong>有用<br>' + st.count + ' 条体验</div>' +
    '</article>';
  }

  function expCard(e) {
    var shop = shopById(e.shopId);
    var done = usefulSet.indexOf(e.id) >= 0;
    return '<article class="card exp-card">' +
      '<div class="exp-head">' +
        '<div class="avatar">' + esc((e.author || '共').slice(0, 1)) + '</div>' +
        '<div><div class="exp-author">' + esc(e.author) + '</div><div class="exp-time">' + kit.fmtDate(e.ts) + '</div></div>' +
        '<button class="exp-shop" data-action="open-shop" data-id="' + esc(e.shopId) + '">' + esc(shop ? shop.name : '小店') + '</button>' +
      '</div>' +
      '<p class="exp-text">' + esc(e.text) + '</p>' +
      '<div class="exp-foot">' +
        '<button class="useful-btn' + (done ? ' done' : '') + '" data-action="useful" data-id="' + esc(e.id) + '">' +
          (done ? '已标记有用' : '有用') + ' · ' + usefulCount(e) +
        '</button>' +
        (e.verified ? '<span class="verified">真实到店/购买</span>' : '') +
        '<button class="link-btn" data-action="open-correct" data-id="' + esc(e.shopId) + '">纠错</button>' +
      '</div>' +
      (e.tags && e.tags.length ? '<div class="shop-tags" style="margin-top:10px">' + e.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
    '</article>';
  }

  /* ---------- 页面 ---------- */

  function homeView() {
    var totalExps = allExperiences().length;
    var shops = seed.shops.filter(function (s) {
      return state.category === '全部' || s.category === state.category;
    });
    var latest = allExperiences().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 3);

    return '<div class="page">' +
      '<section class="hero">' +
        '<div class="hero-kicker">COMMONGAIN LIFE · 身边小店共建推荐</div>' +
        '<h1>' + esc(cfg.tagline) + '</h1>' +
        '<p>分享一次真实体验，帮邻居少踩坑；你的分享会被记录为贡献。不涉及支付、下单与任何资金。</p>' +
        '<div class="hero-actions">' +
          '<button class="btn btn-light" data-action="open-publish">分享体验</button>' +
          '<button class="btn btn-ghost-light" data-action="nav" data-tab="feed">看看大家怎么说</button>' +
        '</div>' +
        '<div class="hero-stats"><span>' + seed.shops.length + ' 家小店</span><span>' + totalExps + ' 条真实体验</span><span>0 元交易</span></div>' +
      '</section>' +
      '<div class="chips">' + seed.categories.map(function (c) {
        return '<button class="chip' + (state.category === c ? ' active' : '') + '" data-action="set-category" data-category="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('') + '</div>' +
      '<div class="section-title"><h2>附近的小店</h2><span class="muted">' + shops.length + ' 家</span></div>' +
      '<div class="shop-list">' + (shops.length ? shops.map(shopCard).join('') : '<div class="card empty">这个分类暂时还没有小店，换个分类看看。</div>') + '</div>' +
      '<div class="section-title"><h2>最新体验</h2><button class="link" data-action="nav" data-tab="feed">查看全部</button></div>' +
      latest.map(expCard).join('') +
      kit.complianceFooter(cfg.compliance) +
    '</div>';
  }

  function feedView() {
    var list = allExperiences().sort(function (a, b) {
      if (state.sort === 'useful') return usefulCount(b) - usefulCount(a) || b.ts - a.ts;
      return b.ts - a.ts;
    });
    return '<div class="page">' +
      '<div class="page-head"><h1>大家的真实体验</h1><p>只展示基于真实到店或购买的分享；商家不能删差评，也不能刷好评。</p></div>' +
      '<div class="chips">' +
        '<button class="chip' + (state.sort === 'latest' ? ' active' : '') + '" data-action="set-sort" data-sort="latest">最新</button>' +
        '<button class="chip' + (state.sort === 'useful' ? ' active' : '') + '" data-action="set-sort" data-sort="useful">最多有用</button>' +
      '</div>' +
      '<div style="margin-top:10px">' + list.map(expCard).join('') + '</div>' +
      kit.complianceFooter(cfg.compliance) +
    '</div>';
  }

  function contribView() {
    var records = contributions.slice().sort(function (a, b) { return b.ts - a.ts; });
    return '<div class="page">' +
      '<div class="section-title"><h2>我的贡献</h2><span class="muted">仅记录参与</span></div>' +
      '<section class="score-card">' +
        '<div class="score-label">贡献分（预演 · 非金额）</div>' +
        '<div class="score-value"><strong>' + score() + '</strong><span>不可交易 · 不可提现 · 不承诺收益</span></div>' +
        '<div class="score-grid">' +
          '<div><b>' + countBy('publish') + '</b><span>发布体验</span></div>' +
          '<div><b>' + countBy('useful') + '</b><span>有用验证</span></div>' +
          '<div><b>' + countBy('correct') + '</b><span>提交纠错</span></div>' +
        '</div>' +
      '</section>' +
      '<div class="section-title"><h2>贡献怎么记</h2><span class="muted">原型规则</span></div>' +
      '<section class="card rule-list">' +
        '<div class="rule-item"><span>发布一条真实体验</span><b>+5</b></div>' +
        '<div class="rule-item"><span>标记一条体验「有用」</span><b>+1</b></div>' +
        '<div class="rule-item"><span>提交小店信息纠错（待核实）</span><b>+2</b></div>' +
        '<div class="rule-item"><span>完善小店信息（即将开放）</span><b>+3</b></div>' +
      '</section>' +
      '<p class="muted" style="margin:10px 4px 0">贡献分只用于记录参与，不代表任何金额，不可转让、不可提现；未来贡献分账资格以正式规则为准，按当期真实收入计算，可能为零。</p>' +
      '<div class="section-title"><h2>我的记录</h2></div>' +
      (records.length
        ? '<section class="card" style="padding:4px 14px">' + records.map(function (r) {
            return '<div class="record-item"><span class="record-dot"></span>' +
              '<div class="record-main"><div class="record-title">' + esc(r.title) + '</div><div class="record-sub">' + kit.fmtDate(r.ts) + ' · 预演（税前）</div></div>' +
              '<span class="record-points">+' + r.points + '</span></div>';
          }).join('') + '</section>'
        : '<div class="card empty">还没有贡献记录。<br><button class="btn btn-primary btn-sm" style="margin-top:12px" data-action="open-publish">去分享第一条真实体验</button></div>') +
      kit.complianceFooter(cfg.compliance) +
    '</div>';
  }

  function meView() {
    return '<div class="page">' +
      '<div class="section-title"><h2>我的</h2></div>' +
      '<section class="card profile-card">' +
        '<div class="profile-avatar">' + esc((profile.name || '我').slice(0, 1)) + '</div>' +
        '<div style="flex:1;min-width:0">' +
          '<div class="profile-name">' + esc(profile.name || '我') + '</div>' +
          '<div class="profile-role">使用者即所有者 · 成员资格（规划中）</div>' +
        '</div>' +
        '<button class="btn btn-soft btn-sm" data-action="edit-name">改昵称</button>' +
      '</section>' +
      '<div class="stat-strip">' +
        '<div><b>' + score() + '</b><span>贡献分（预演）</span></div>' +
        '<div><b>' + countBy('publish') + '</b><span>发布体验</span></div>' +
        '<div><b>' + countBy('useful') + '</b><span>有用验证</span></div>' +
      '</div>' +
      '<section class="card" style="margin-top:12px">' +
        '<b style="display:block;font-size:13px;margin-bottom:4px">使用者即所有者（规划中）</b>' +
        '<p class="muted" style="margin:0">平台由使用它的人共同拥有：每位实名使用者与参与共建者各获一份等额成员资格，不可转让、不可交易、不承诺收益；贡献记录决定贡献分账资格（按当期真实收入与贡献计算，可能为零）。</p>' +
      '</section>' +
      '<div class="section-title"><h2>规则与数据</h2></div>' +
      '<section class="card menu-list">' +
        '<button class="menu-item" data-action="open-rules"><span>贡献规则与边界</span><span class="arrow">›</span></button>' +
        '<button class="menu-item" data-action="open-about"><span>关于本原型</span><span class="arrow">›</span></button>' +
        '<button class="menu-item" data-action="reset-data"><span>重置演示数据</span><span class="arrow">›</span></button>' +
      '</section>' +
      '<p class="muted" style="margin:12px 4px 0">所有内容仅保存在本机浏览器（localStorage），不上传服务器；清除浏览器数据或点击重置即可清空。</p>' +
      kit.complianceFooter(cfg.compliance) +
    '</div>';
  }

  /* ---------- 弹层 ---------- */

  function sheetWrap(title, inner) {
    return '<div class="overlay" data-action="overlay">' +
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(title) + '">' +
        '<div class="sheet-handle"></div>' +
        '<div class="sheet-head"><h3>' + esc(title) + '</h3><button class="close-btn" data-action="close-sheet" aria-label="关闭">×</button></div>' +
        inner +
      '</div>' +
    '</div>';
  }

  function shopSheet(shopId) {
    var shop = shopById(shopId);
    if (!shop) return '';
    var list = experiencesOfShop(shopId);
    return sheetWrap(shop.name,
      '<div class="card detail-hero" style="box-shadow:none;background:#fafbf9">' +
        '<div class="shop-avatar" style="background:' + esc(shop.color) + '">' + esc(shop.name.slice(0, 1)) + '</div>' +
        '<div style="min-width:0">' +
          '<div class="shop-name">' + esc(shop.name) + '</div>' +
          '<div class="shop-meta">' + esc(shop.category) + ' · 店主 ' + esc(shop.owner) + '</div>' +
          '<div class="detail-desc">' + esc(shop.desc) + '</div>' +
          '<div class="shop-tags" style="margin-top:8px">' +
            shop.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') +
            '<span class="tag orange">招牌：' + esc(shop.signature) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="detail-info"><span>地址：' + esc(shop.address) + '</span><span>营业：' + esc(shop.hours) + '</span></div>' +
      '<div class="detail-actions">' +
        '<button class="btn btn-primary btn-sm" style="flex:1" data-action="open-publish" data-id="' + esc(shop.id) + '">分享这家店的体验</button>' +
        '<button class="btn btn-outline btn-sm" data-action="open-correct" data-id="' + esc(shop.id) + '">信息纠错</button>' +
      '</div>' +
      '<div class="section-title" style="margin-top:14px"><h2>这家店的真实体验</h2><span class="muted">' + list.length + ' 条</span></div>' +
      (list.length ? list.map(expCard).join('') : '<div class="card empty">还没有人分享，来写第一条真实体验吧。</div>')
    );
  }

  function publishSheet(presetShopId) {
    var selectedId = presetShopId || seed.shops[0].id;
    return sheetWrap('分享真实体验',
      '<div class="field"><label>哪家小店？</label><div class="shop-pick">' +
        seed.shops.map(function (s) {
          return '<button class="pick-chip' + (s.id === selectedId ? ' active' : '') + '" data-action="pick-shop" data-id="' + esc(s.id) + '">' + esc(s.name) + '</button>';
        }).join('') +
      '</div></div>' +
      '<div class="field"><label for="exp-text">你的真实体验</label>' +
        '<textarea id="exp-text" maxlength="240" placeholder="说说你买了什么、体验如何、值不值得邻居去？"></textarea>' +
        '<div class="form-hint">最多 240 字；请写清具体细节，避免夸大或贬低。</div>' +
      '</div>' +
      '<div class="field"><label>标签（可选）</label><div class="shop-pick">' +
        seed.quickTags.map(function (t) {
          return '<button class="pick-chip pick-tag" data-action="toggle-tag">' + esc(t) + '</button>';
        }).join('') +
      '</div></div>' +
      '<label class="check-row"><input type="checkbox" id="confirm-real">' +
        '<span>我确认这是基于本人真实到店或购买体验，没有受商家委托刷好评，也没有夸大或贬低。</span></label>' +
      '<button class="btn btn-primary btn-block" data-action="submit-publish">发布体验（贡献分 +5 · 预演）</button>' +
      '<div class="form-hint" style="text-align:center;margin-top:10px">发布后公开显示你的共建者昵称；贡献分仅记录参与，不可交易、不承诺收益。</div>'
    );
  }

  function correctSheet(shopId) {
    var shop = shopById(shopId);
    return sheetWrap('提交小店纠错',
      '<p class="muted" style="margin:0 0 12px">对象：' + esc(shop ? shop.name : '小店') + '。纠错会由其他共建者核实，不直接修改商家信息。</p>' +
      '<div class="field"><label for="corr-text">哪里不准确？</label>' +
        '<textarea id="corr-text" maxlength="200" placeholder="例如：营业时间已改、地址写错、招牌商品下架……"></textarea>' +
      '</div>' +
      '<button class="btn btn-primary btn-block" data-action="submit-correct" data-id="' + esc(shopId) + '">提交纠错（贡献分 +2 · 预演）</button>' +
      '<div class="form-hint" style="text-align:center;margin-top:10px">纠错为演示记录，不涉及任何报酬或资金。</div>'
    );
  }

  function rulesSheet() {
    return sheetWrap('贡献规则与边界',
      '<section class="card rule-list" style="box-shadow:none;background:#fafbf9">' +
        '<div class="rule-item"><span>发布一条真实体验</span><b>+5</b></div>' +
        '<div class="rule-item"><span>标记一条体验「有用」</span><b>+1</b></div>' +
        '<div class="rule-item"><span>提交小店信息纠错（待核实）</span><b>+2</b></div>' +
        '<div class="rule-item"><span>完善小店信息（即将开放）</span><b>+3</b></div>' +
      '</section>' +
      '<div class="section-title"><h2>我们不做的事</h2></div>' +
      '<ul class="rule-bullets">' +
        '<li>不发币：贡献分不可交易、不可提现、不可炒作；</li>' +
        '<li>不设资金池：本原型不涉及任何支付、下单、配送与资金归集；</li>' +
        '<li>不做多级分销：没有邀请层级奖励，转发只是分享；</li>' +
        '<li>不承诺收益：所有数字为预演（税前），不构成任何回报承诺；</li>' +
        '<li>不刷好评：体验必须真实，商家不能删差评、不能刷好评；</li>' +
        '<li>不卖身份：成员资格不出售、不可交易，不按出资比例分配。</li>' +
      '</ul>' +
      '<p class="muted" style="margin:10px 4px 0">贡献分只用于记录参与，未来是否形成贡献分账、以什么规则形成，以正式章程与持牌顾问意见为准；资格不等于结果，可能为零。</p>' +
      kit.complianceFooter(cfg.compliance)
    );
  }

  function aboutSheet() {
    return sheetWrap('关于本原型',
      '<p class="muted" style="margin:0 0 10px">共盈生活是「共盈计划 CommonGain」的第一个场景 App 原型，从日常购物与民生服务切入：先帮身边小店被看见，把真实体验与贡献记录下来。</p>' +
      '<p class="muted" style="margin:0 0 10px">当前阶段：早期原型（prototype）。所有店铺、人物与体验均为虚构演示数据；数据仅保存在本机浏览器。</p>' +
      '<p class="muted" style="margin:0 0 10px">本原型不涉及支付、下单、配送、钱包、返利、邀请层级奖励，也不提供任何金融服务或收益承诺。</p>' +
      '<p class="muted" style="margin:0">开源许可：AGPL-3.0-or-later（正式公开时随代码提供）。</p>'
    );
  }

  function nameSheet() {
    return sheetWrap('修改昵称',
      '<div class="field"><label for="name-input">共建者昵称</label>' +
        '<input type="text" id="name-input" maxlength="12" value="' + esc(profile.name || '') + '" placeholder="最多 12 个字"></div>' +
      '<button class="btn btn-primary btn-block" data-action="save-name">保存</button>' +
      '<div class="form-hint" style="text-align:center;margin-top:10px">昵称只保存在本机，用于体验署名。</div>'
    );
  }

  function sheetHTML() {
    if (!state.sheet) return '';
    var s = state.sheet;
    if (s.type === 'shop') return shopSheet(s.shopId);
    if (s.type === 'publish') return publishSheet(s.shopId);
    if (s.type === 'correct') return correctSheet(s.shopId);
    if (s.type === 'rules') return rulesSheet();
    if (s.type === 'about') return aboutSheet();
    if (s.type === 'name') return nameSheet();
    return '';
  }

  /* ---------- 渲染 ---------- */

  function viewHTML() {
    if (state.tab === 'feed') return feedView();
    if (state.tab === 'contrib') return contribView();
    if (state.tab === 'me') return meView();
    return homeView();
  }

  function render() {
    var root = document.getElementById('app');
    root.innerHTML = topbar() + viewHTML() + bottomNav() + sheetHTML();
  }

  /* ---------- 交互 ---------- */

  function handleUseful(id) {
    if (usefulSet.indexOf(id) >= 0) {
      kit.toast('已经标记过啦');
      return;
    }
    var exp = expById(id);
    if (!exp) return;
    usefulSet.push(id);
    store.write(KEYS.useful, usefulSet);
    addContribution('useful', '标记一条体验有用', 1, id);
    render();
    kit.toast('已标记有用，贡献分 +1（预演）');
  }

  function handlePublish() {
    var pick = document.querySelector('.shop-pick .pick-chip.active[data-action="pick-shop"]');
    var shopId = pick ? pick.getAttribute('data-id') : '';
    var textEl = document.getElementById('exp-text');
    var text = textEl ? textEl.value.trim() : '';
    var checked = document.getElementById('confirm-real');
    if (!shopId) { kit.toast('请选择一家小店'); return; }
    if (text.length < 8) { kit.toast('再多写一点吧（至少 8 个字）'); return; }
    if (!checked || !checked.checked) { kit.toast('请先确认这是你的真实体验'); return; }
    var tags = [];
    document.querySelectorAll('.pick-tag.active').forEach(function (el) { tags.push(el.textContent); });
    var exp = {
      id: 'u' + Date.now(),
      shopId: shopId,
      author: profile.name || '共建者',
      text: text,
      tags: tags.length ? tags : ['真实体验'],
      ts: Date.now(),
      verified: true,
      baseUseful: 0,
      isUser: true
    };
    userExps.unshift(exp);
    store.write(KEYS.exps, userExps);
    addContribution('publish', '发布真实体验 · ' + ((shopById(shopId) || {}).name || '小店'), 5, exp.id);
    state.sheet = null;
    state.tab = 'feed';
    render();
    kit.toast('已发布，贡献分 +5（预演）');
    window.scrollTo(0, 0);
  }

  function handleCorrect(shopId) {
    var el = document.getElementById('corr-text');
    var text = el ? el.value.trim() : '';
    if (text.length < 4) { kit.toast('请简单说明哪里不准确（至少 4 个字）'); return; }
    var shop = shopById(shopId);
    addContribution('correct', '提交小店纠错 · ' + (shop ? shop.name : '小店'), 2, shopId);
    state.sheet = null;
    render();
    kit.toast('已提交纠错，贡献分 +2（预演）');
  }

  function resetData() {
    if (typeof window.confirm === 'function' && !window.confirm('确定重置所有演示数据？贡献记录与已发布体验都会清空。')) return;
    store.remove(KEYS.profile);
    store.remove(KEYS.exps);
    store.remove(KEYS.useful);
    store.remove(KEYS.contrib);
    profile = { name: '我', joinedAt: Date.now() };
    userExps = [];
    usefulSet = [];
    contributions = [];
    state = { tab: 'home', category: '全部', sort: 'latest', sheet: null };
    render();
    kit.toast('已重置演示数据');
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    var id = el.getAttribute('data-id');

    if (action === 'overlay' && ev.target !== el) return;
    if (action === 'overlay' || action === 'close-sheet') { state.sheet = null; render(); return; }
    if (action === 'nav') {
      state.tab = el.getAttribute('data-tab');
      state.sheet = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (action === 'set-category') { state.category = el.getAttribute('data-category'); render(); return; }
    if (action === 'set-sort') { state.sort = el.getAttribute('data-sort'); render(); return; }
    if (action === 'open-shop') { state.sheet = { type: 'shop', shopId: id }; render(); return; }
    if (action === 'open-publish') { state.sheet = { type: 'publish', shopId: id || null }; render(); return; }
    if (action === 'open-correct') { state.sheet = { type: 'correct', shopId: id }; render(); return; }
    if (action === 'open-rules') { state.sheet = { type: 'rules' }; render(); return; }
    if (action === 'open-about') { state.sheet = { type: 'about' }; render(); return; }
    if (action === 'edit-name') { state.sheet = { type: 'name' }; render(); return; }
    if (action === 'useful') { handleUseful(id); return; }
    if (action === 'submit-publish') { handlePublish(); return; }
    if (action === 'submit-correct') { handleCorrect(id); return; }
    if (action === 'reset-data') { resetData(); return; }
    if (action === 'save-name') {
      var input = document.getElementById('name-input');
      var name = input ? input.value.trim() : '';
      if (!name) { kit.toast('昵称不能为空'); return; }
      profile.name = name.slice(0, 12);
      store.write(KEYS.profile, profile);
      state.sheet = null;
      render();
      kit.toast('昵称已更新');
      return;
    }
    if (action === 'pick-shop') {
      document.querySelectorAll('.shop-pick .pick-chip[data-action="pick-shop"]').forEach(function (b) { b.classList.remove('active'); });
      el.classList.add('active');
      return;
    }
    if (action === 'toggle-tag') { el.classList.toggle('active'); return; }
  });

  render();
})();
