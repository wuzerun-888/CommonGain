/* 透明账本 · 分配规则与预演看板（零依赖；算法直接调用 shared/sdk/browser/common-gain.js）
 * 口径：docs/product/分配参数参考.md、docs/compliance/共盈方案具体规则.md
 * 所有金额均为预演（税前），不构成收益承诺；保底池是当期可分配收入的计提比例，不是保底收益或本金保障承诺。
 * 参与者口径：参与者 = 使用平台的用户，不是开发者；开发与参与共建者报酬从发展基金 20% 列支。
 * 依法纳税声明：实际到账以「税后」为准，即税前金额扣除依法代扣代缴的国家税收；
 * 代扣税款走独立 TAX_REMITTANCE 指令全额缴入国家财政，平台不截留、不抵扣、不返还；坚持依法纳税，永远支持国家发展。
 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var CG = window.CommonGain;
  var seed = window.CG_LEDGER_SEED;
  var store = kit.createStore(cfg.storagePrefix);

  var DAY = 86400000;

  var TAX_LABELS = {
    commission: '交易佣金',
    data: '数据授权',
    relation: '关系链',
    content: '内容变现',
    governance: '治理分账（争议税目）',
    time: '时间贡献',
    ops: '运营贡献',
    verification: '验证分账（争议税目）'
  };

  var ui = { page: 'sim', gross: seed.defaultGross, scenario: 'normal' };
  var settings = store.read('settings', null);
  if (settings) {
    if (typeof settings.gross === 'number' && settings.gross > 0) ui.gross = settings.gross;
    if (settings.scenario === 'super') ui.scenario = settings.scenario;
  }

  function saveSettings() {
    store.write('settings', { gross: ui.gross, scenario: ui.scenario });
  }

  /* ---------- 数据与计算 ---------- */

  var memberMap = {};
  seed.members.forEach(function (m) { memberMap[m.id] = m; });

  function buildContributions() {
    var now = Date.now();
    return seed.contributions.map(function (c) {
      var value = c.value;
      if (ui.scenario === 'super' && c.id === 'azhen') value = value * 10;
      var rec = { id: c.id, type: c.type, value: value, quality: 1, timestamp: now - c.daysAgo * DAY };
      if (c.verifiedBy) rec.verifiedBy = c.verifiedBy;
      return rec;
    });
  }

  function dominantType(memberId) {
    var best = null;
    seed.contributions.forEach(function (c) {
      if (c.id !== memberId) return;
      if ((c.type === 'time' || c.type === 'ops') && !c.verifiedBy) return;
      var t = CG.CONTRIBUTION_TYPES[c.type];
      if (!t) return;
      var score = c.value * t.weight;
      if (!best || score > best.score) best = { type: c.type, score: score };
    });
    return best ? best.type : 'trade';
  }

  function compute() {
    var contributions = buildContributions();
    var sim = CG.simulate({ monthlyRevenue: ui.gross, merchantSaving: 0, contributions: contributions });
    var norm = CG.normalize(contributions);
    var scoreMap = norm.scores || {};
    var rows = sim.payouts.map(function (p) {
      var m = memberMap[p.id] || { name: p.id, role: '' };
      var dt = dominantType(p.id);
      return {
        id: p.id,
        name: m.name,
        role: m.role,
        score: scoreMap[p.id] || 0,
        weight: p.weight,
        guarantee: p.guarantee,
        merit: p.merit,
        amount: p.amount,
        withheld: p.withheldAmount || 0,
        net: p.netAmount != null ? p.netAmount : p.amount,
        capped: !!p.capped,
        taxCategory: dt,
        taxLabel: TAX_LABELS[dt] || TAX_LABELS.commission
      };
    });
    var totalAmount = rows.reduce(function (s, r) { return s + r.amount; }, 0);
    var totalWithheld = rows.reduce(function (s, r) { return s + r.withheld; }, 0);
    var totalNet = rows.reduce(function (s, r) { return s + r.net; }, 0);
    return {
      sim: sim,
      rows: rows,
      totalAmount: totalAmount,
      totalWithheld: totalWithheld,
      totalNet: totalNet,
      roundingGap: sim.distributable - totalAmount,
      fairness: sim.fairness || norm.report || {}
    };
  }

  /* ---------- 渲染工具 ---------- */

  function esc(s) { return kit.esc(s); }

  function money(n, digits) {
    var d = digits == null ? 2 : digits;
    var v = Number(n || 0);
    var fixed = v.toFixed(d);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return '¥' + parts.join('.');
  }

  function pct(w) { return (w * 100).toFixed(2) + '%'; }

  function topbar() {
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">账</span>' + esc(cfg.name) + '</div>' +
      '<span class="proto-badge">预演（税前）</span>' +
      '</header>';
  }

  function nav() {
    var items = [
      { key: 'sim', label: '模拟', icon: '◎' },
      { key: 'detail', label: '明细', icon: '≡' },
      { key: 'rules', label: '规则', icon: '§' }
    ];
    return '<nav class="bottom-nav nav-3">' + items.map(function (it) {
      var active = ui.page === it.key ? ' active' : '';
      return '<button class="nav-item' + active + '" data-action="nav" data-page="' + it.key + '">' +
        '<span class="nav-icon">' + it.icon + '</span><span>' + it.label + '</span></button>';
    }).join('') + '</nav>';
  }

  var TAX_DECLARATION =
    '<strong>依法纳税声明：</strong>本账本的实际到账口径为<b>税后</b>金额，即已扣除依法代扣代缴的国家税收；' +
    '代扣税款通过独立 <code>TAX_REMITTANCE</code> 指令全额缴入国家财政，平台不截留、不抵扣、不返还，' +
    '不做任何税收优惠安排。我们坚持依法纳税，<b>永远支持国家发展</b>与社会建设。' +
    '<span class="tax-decl-note">当前为模拟模式（未配置真实税率，代扣显示 0），但税务义务不为零；真实运行时按法域税率由持牌通道代扣代缴。</span>';

  function taxDeclaration() {
    return '<section class="tax-decl">' + TAX_DECLARATION + '</section>';
  }

  function render() {
    var root = document.getElementById('app');
    var body = '';
    if (ui.page === 'sim') body = renderSim();
    else if (ui.page === 'detail') body = renderDetail();
    else body = renderRules();
    root.innerHTML = topbar() + taxDeclaration() + body + nav() + kit.complianceFooter(cfg.compliance);
  }

  /* ---------- 模拟页 ---------- */

  function renderSim() {
    var res = compute();
    var sim = res.sim;
    var gross = sim.gross;
    var devFund = gross * 0.20;
    var endowment = gross * 0.10;
    var ops = gross * 0.15;
    var pool = sim.distributable;

    var presets = [10000, 50000, 100000, 200000].map(function (v) {
      var on = ui.gross === v ? ' active' : '';
      return '<button class="chip' + on + '" data-action="preset" data-amount="' + v + '">' + (v / 10000) + ' 万</button>';
    }).join('');

    var scenarioBtns =
      '<button class="seg' + (ui.scenario === 'normal' ? ' active' : '') + '" data-action="scenario" data-scenario="normal">正常情景</button>' +
      '<button class="seg' + (ui.scenario === 'super' ? ' active' : '') + '" data-action="scenario" data-scenario="super">超级贡献者（第一名 ×10）</button>';

    var waterRows = [
      { label: '发展基金 20%', amount: devFund, note: '其中永续共创基金 ' + money(endowment, 0) + '（毛收入 10%，主金只增不减），可用 ' + money(devFund - endowment, 0) + '；开发与参与共建者的报酬从这里列支，不占参与者分账池', cls: 'wf-dev' },
      { label: '运营成本 15%', amount: ops, note: '基础设施、合规与人力；平台承担税负不得高于此计提', cls: 'wf-ops' },
      { label: '参与者分账池 65%', amount: pool, note: '参与者 = 使用平台的用户（消费者、分享者、验证者等），不是开发者或共建团队；下面按「保底 30% + 贡献 70%」在池内分配', cls: 'wf-pool' }
    ];

    var water = waterRows.map(function (r) {
      return '<div class="water-row">' +
        '<div class="water-head"><span>' + esc(r.label) + '</span><b>' + money(r.amount) + '</b></div>' +
        '<div class="water-bar"><i class="' + r.cls + '" style="width:' + (gross > 0 ? Math.round(r.amount / gross * 100) : 0) + '%"></i></div>' +
        '<p class="water-note">' + esc(r.note) + '</p>' +
        '</div>';
    }).join('');

    var fair = res.fairness;
    var fairHtml = '<div class="stat-grid">' +
      stat(fair.participants || 0, '有效参与人数') +
      stat(fair.cappedCount || 0, '触顶（3%）人数') +
      stat(pct(fair.maxWeight || 0), '最高权重') +
      stat(pct(fair.minWeight || 0), '最低权重') +
      stat((fair.spread ? fair.spread.toFixed(2) : '—') + ' 倍', '最大/最小差距') +
      stat(pct(fair.poolUtilization || 0), '权重合计（应为 100%）') +
      '</div>';

    var rowsHtml = res.rows.slice(0, 10).map(function (r, i) {
      return '<div class="payout-row">' +
        '<div class="payout-main">' +
          '<div class="payout-name"><b>' + (i + 1) + '. ' + esc(r.name) + '</b>' +
          (r.capped ? '<span class="cap-badge">封顶 3%</span>' : '') + '</div>' +
          '<span class="payout-role">' + esc(r.role) + ' · 贡献分值 ' + r.score.toFixed(1) + '</span>' +
        '</div>' +
        '<div class="payout-weight"><b>' + pct(r.weight) + '</b><span>保底 ' + pct(r.guarantee) + ' + 贡献 ' + pct(r.merit) + '</span></div>' +
        '<div class="payout-money"><b>' + money(r.amount) + '</b><span>代扣 ' + money(r.withheld) + ' · 税后 ' + money(r.net) + '</span></div>' +
        '</div>';
    }).join('');

    return '<main class="page">' +
      '<section class="hero">' +
        '<div class="hero-kicker">透明账本 · 信任基础设施</div>' +
        '<h1>每一笔分账，都能自己算一遍</h1>' +
        '<p>输入当期可分配毛收入，按引擎同一套算法实时拆解：钱去哪了、每个人为什么拿这么多、3% 封顶怎么生效。</p>' +
        '<p class="hero-note">口径说明：<b>参与者 = 使用平台的用户</b>，不是开发者；开发与参与共建者的报酬从<b>发展基金 20%</b> 中列支，不占参与者分账池。</p>' +
        '<p class="hero-note"><b>使用者即所有者</b>：平台由使用它的人共同拥有（成员资格，规划中）；不分份额、不可交易、不承诺收益。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">① 输入当期毛收入（元）</h2>' +
        '<input id="f-gross" class="gross-input" type="number" min="1" step="100" value="' + esc(ui.gross) + '" inputmode="numeric">' +
        '<div class="chips">' + presets + '</div>' +
        '<div class="seg-row">' + scenarioBtns + '</div>' +
        '<p class="muted small">只是预演：分账以当期真实收入为前提，可能为零；输入值不会离开这台设备。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">② 毛收入怎么拆</h2>' + water +
        '<p class="muted small">注意：「保底 30% / 贡献 70%」是分账池内部的权重，不是毛收入的 30% / 70%。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">③ 公平性体检</h2>' + fairHtml +
        '<p class="muted small">单人总权重硬上限 3%；触顶部分按贡献比例重分给未触顶者，不浪费。参数调整须先出确定性公平性报告，再经公开讨论。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">④ 每个人怎么分（预演·税前）</h2>' +
        '<p class="muted small">实际到账看<b>税后</b>列：税后 = 税前 − 依法代扣代缴的国家税收；国家税收全额上缴财政。</p>' +
        '<div class="payout-list">' + rowsHtml + '</div>' +
        (res.rows.length > 10 ? '<button class="btn-more" data-action="nav" data-page="detail">查看全部 ' + res.rows.length + ' 人明细 →</button>' : '') +
        '<div class="sum-row"><span>分账合计（税前）</span><b>' + money(res.totalAmount) + '</b></div>' +
        '<div class="sum-row"><span>代扣国家税收合计（模拟模式）</span><b>' + money(res.totalWithheld) + '</b></div>' +
        '<div class="sum-row"><span>税后合计（已扣国家税收）</span><b>' + money(res.totalNet) + '</b></div>' +
        (Math.abs(res.roundingGap) >= 0.01 ? '<p class="muted small">与分账池的尾差 ' + money(res.roundingGap) + '，来自逐人四舍五入到分。</p>' : '') +
        '<p class="muted small">' + esc(sim.disclaimer) + '</p>' +
      '</section>' +
      '</main>';
  }

  function stat(value, label) {
    return '<div class="stat"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';
  }

  /* ---------- 明细页 ---------- */

  function renderDetail() {
    var res = compute();
    var gross = res.sim.gross;
    var pool = res.sim.distributable;

    var table = res.rows.map(function (r) {
      return '<tr>' +
        '<td><b>' + esc(r.name) + '</b>' + (r.capped ? ' <em class="cap-inline">封顶</em>' : '') + '</td>' +
        '<td>' + pct(r.weight) + '</td>' +
        '<td>' + money(r.amount) + '</td>' +
        '<td>' + money(r.withheld) + '</td>' +
        '<td>' + money(r.net) + '</td>' +
        '<td>' + esc(r.taxLabel) + '</td>' +
        '</tr>';
    }).join('');

    var sample = res.rows[0];
    var instruction = sample
      ? 'CLEARING-' + String(1).padStart(3, '0') + ' · 收款人 ' + sample.name + ' · 税前 ' + money(sample.amount) +
        ' · 代扣 ' + money(sample.withheld) + ' · 税后 ' + money(sample.net) +
        ' · 税目 ' + sample.taxLabel + ' · 通道：持牌清分通道（抽象）'
      : '';

    return '<main class="page">' +
      '<div class="page-head"><h1>分账明细</h1><p>每笔记录同时保留税前、代扣、税后三个值；实际到账以税后为准（已扣除依法代扣代缴的国家税收）；代扣税款走独立指令，全额上缴财政，不进入平台账户。</p></div>' +

      '<section class="card block">' +
        '<h2 class="block-title">逐人明细（预演·税前）</h2>' +
        '<div class="table-wrap"><table class="ledger-table">' +
          '<thead><tr><th>成员</th><th>权重</th><th>税前</th><th>代扣</th><th>税后</th><th>税目</th></tr></thead>' +
          '<tbody>' + table + '</tbody>' +
        '</table></div>' +
        '<div class="sum-row"><span>分账池</span><b>' + money(pool) + '</b></div>' +
        '<div class="sum-row"><span>税前合计</span><b>' + money(res.totalAmount) + '</b></div>' +
        '<div class="sum-row"><span>代扣国家税收合计</span><b>' + money(res.totalWithheld) + '</b></div>' +
        '<div class="sum-row"><span>税后合计（已扣国家税收）</span><b>' + money(res.totalNet) + '</b></div>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">清分指令（示例）</h2>' +
        '<code class="instruction">' + esc(instruction) + '</code>' +
        '<p class="muted small">平台只生成清分指令，不沉淀资金；税款另走独立的 TAX_REMITTANCE 指令。原型不连接任何真实通道。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">两套报送口径（不可互推）</h2>' +
        '<div class="report-grid">' +
          '<div><b>中国 · gross</b><span>收入总额，不扣佣金</span><em>' + money(res.totalAmount) + '</em></div>' +
          '<div><b>欧盟 DAC7 · net</b><span>扣除平台费用后的净额</span><em>' + money(res.totalNet) + '</em></div>' +
        '</div>' +
        '<p class="muted small">两套口径必须同时保存，不能用一个推另一个。当前为模拟模式：代扣为 0，但税务义务不为零；真实税率由持牌税务顾问按法域注入。</p>' +
      '</section>' +

      '<section class="card block">' +
        '<h2 class="block-title">数据说明</h2>' +
        '<p class="muted small">' + seed.members.length + ' 位成员、' + seed.contributions.length + ' 条贡献记录均为虚构演示数据；毛收入 ' + money(gross) + ' 为手工输入。阿青有一条未双人验证的时间贡献，按规则仅存证、不计分。演示成员均为平台使用者；开发与参与共建者报酬从发展基金列支，不占本分账池。</p>' +
      '</section>' +
      '</main>';
  }

  /* ---------- 规则页 ---------- */

  function renderRules() {
    var dims = Object.keys(CG.CONTRIBUTION_TYPES).map(function (k) {
      var t = CG.CONTRIBUTION_TYPES[k];
      return '<div class="dim-row"><b>' + esc(t.label) + '</b><code>' + esc(k) + '</code><em>×' + t.weight.toFixed(2) + '</em></div>';
    }).join('');

    return '<main class="page">' +
      '<div class="page-head"><h1>规则口径</h1><p>与引擎代码及《分配参数参考》一致；本文冲突时以引擎与规则全文为准。</p></div>' +

      '<section class="card block"><h2 class="block-title">一、毛收入拆分</h2>' +
        '<div class="rule-table">' +
          ruleRow('发展基金 20%', '其中永续共创基金 10%（主金不可分配、只增不减）；其余用于开发与参与共建者报酬、治理与公共事务——开发与共建者的回报从这里出，不占参与者分账池') +
          ruleRow('运营成本 15%', '基础设施、合规与人力；平台承担税负不得高于此计提') +
          ruleRow('参与者分账池 65%', '参与者 = 使用平台的用户，不是开发者或共建团队；毛收入扣除前两项后的部分') +
        '</div></section>' +

      '<section class="card block"><h2 class="block-title">二、分账池内部（双轨，只分给使用者）</h2>' +
        '<p class="muted small">本池只面向使用平台的用户（消费者、分享者、验证者、内容贡献者等）；开发与参与共建者的报酬从发展基金 20% 列支，不参与本池分配。</p>' +
        '<ul class="rule-bullets">' +
          '<li><b>保底池 30%</b>：按有效人头均分；有效 = 实名 + 至少一次有效贡献。它是当期可分配收入的计提比例，<b>不是保底收益或本金保障承诺</b>；</li>' +
          '<li><b>贡献池 70%</b>：按归一化贡献权重分配；</li>' +
          '<li><b>单人硬封顶 3%</b>：保底 + 贡献合计不超过 3%，触顶溢出按贡献比例重分给未触顶者；</li>' +
          '<li><b>年度衰减</b>：半衰期 365 天；<b>早期条款</b>：成员未破万时地板下调至 25%，破万自动回到 30%。</li>' +
        '</ul></section>' +

      '<section class="card block"><h2 class="block-title">三、八维贡献权重</h2>' +
        '<div class="dim-list">' + dims + '</div>' +
        '<p class="muted small">时间/运营须双人验证，时间滚动 7 天上限 20h，补录窗口 90 天；质量系数上限 1.5；同一对成员 90 天内互验计分上限 3 条。</p>' +
      '</section>' +

      '<section class="card block"><h2 class="block-title">四、税务与报送</h2>' +
        '<ul class="rule-bullets">' +
          '<li><b>依法纳税</b>：实际到账口径为税后，即税前金额扣除依法代扣代缴的国家税收；坚持依法纳税，永远支持国家发展；</li>' +
          '<li>分账明细必须同时保存税前 / 代扣 / 税后三值，禁止只存税后；</li>' +
          '<li>默认模拟模式：税额为 0，但「税务义务不为零」；</li>' +
          '<li>税款走独立 TAX_REMITTANCE 指令，<b>全额缴入国家财政</b>，不进平台账户、不截留、不抵扣、不返还；</li>' +
          '<li>治理分账、验证分账为争议税目，未配置税率不得默认扣缴；</li>' +
          '<li>中国 gross 与欧盟 DAC7 net 两套报送口径不可互推。</li>' +
        '</ul></section>' +

      '<section class="card block"><h2 class="block-title">五、平台归谁：使用者即所有者（规划中）</h2>' +
        '<ul class="rule-bullets">' +
          '<li><b>共同所有</b>：平台由使用它的人共同拥有——每位实名使用者（消费者、分享者、验证者、内容贡献者）与参与共建者，各获一份<b>等额成员资格</b>；</li>' +
          '<li><b>不分份额</b>：成员资格等额、不可转让、不可交易、不可提现，不承诺收益，不按出资比例分配；</li>' +
          '<li><b>治理与分账</b>：一人一票参与规则讨论；贡献记录决定贡献分账资格（来自当期真实收入、按贡献计算、可能为零）；</li>' +
          '<li><b>开发与共建者</b>：报酬从发展基金 20% 列支，不占使用者分账池。</li>' +
        '</ul>' +
        '<p class="muted small">成员资格的法律形式仍在请持牌顾问确认中；确认前不作为公开招募或任何经济承诺的依据。</p></section>' +

      '<section class="card block"><h2 class="block-title">六、本原型不做什么</h2>' +
        '<p class="muted small">不连接真实支付或清分通道、不保存任何真实个人信息、不启用真实税率、不提供税务筹划建议；参数不可在本页面修改——调整参数须先出公平性报告并经公开讨论。</p></section>' +
      '</main>';
  }

  function ruleRow(k, v) {
    return '<div class="rule-row"><b>' + esc(k) + '</b><span>' + esc(v) + '</span></div>';
  }

  /* ---------- 交互 ---------- */

  function handleClick(el) {
    var action = el.getAttribute('data-action');
    if (action === 'nav') {
      ui.page = el.getAttribute('data-page');
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'preset') {
      ui.gross = Number(el.getAttribute('data-amount')) || seed.defaultGross;
      saveSettings();
      render();
      return;
    }
    if (action === 'scenario') {
      ui.scenario = el.getAttribute('data-scenario') === 'super' ? 'super' : 'normal';
      saveSettings();
      render();
    }
  }

  function handleChange(e) {
    var t = e.target;
    if (!t || t.id !== 'f-gross') return;
    var v = Number(t.value);
    if (!(v > 0)) { kit.toast('请输入大于 0 的金额'); render(); return; }
    ui.gross = Math.min(Math.round(v), 1000000000);
    saveSettings();
    render();
  }

  function init() {
    var root = document.getElementById('app');
    root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (el) handleClick(el);
    });
    root.addEventListener('change', handleChange);
    render();
  }

  if (typeof document !== 'undefined') init();
})();
