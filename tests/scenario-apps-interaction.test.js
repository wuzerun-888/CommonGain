/* 场景 App 交互测试：用最小 DOM 桩跑真实渲染与点击流程。
 * 覆盖四个场景 App：共盈生活 / 共盈议事 / 透明账本 / 共盈沟通。
 * 无框架、无 npm，直接 `node tests/scenario-apps-interaction.test.js`。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

let passed = 0;
let failed = 0;

function check(name, cond) {
  if (cond) {
    passed += 1;
    console.log('  PASS  ' + name);
  } else {
    failed += 1;
    console.log('  FAIL  ' + name);
  }
}

function createStub() {
  const store = {};
  let clockOffset = 0;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + clockOffset])); }
    static now() { return RealDate.now() + clockOffset; }
  }
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };

  const appEl = {
    innerHTML: '',
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; }
  };
  const toastEl = {
    classList: { add() {}, remove() {} },
    setAttribute() {},
    textContent: ''
  };
  const docListeners = {};
  const document = {
    getElementById(id) {
      if (id === 'app') return appEl;
      if (id === 'toast') return toastEl;
      return null;
    },
    addEventListener(type, fn) { docListeners[type] = fn; },
    querySelectorAll() { return []; },
    createElement() {
      return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
    },
    body: { appendChild() {} }
  };

  const session = {};
  const sessionStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(session, k) ? session[k] : null),
    setItem: (k, v) => { session[k] = String(v); }
  };
  const bcInstances = [];
  class FakeBroadcastChannel {
    constructor(name) { this.name = name; this.onmessage = null; this.sent = []; bcInstances.push(this); }
    postMessage(msg) { this.sent.push(msg); }
  }
  class FakeFileReader {
    readAsDataURL() { this.result = 'data:image/png;base64,AAAA'; if (this.onload) this.onload(); }
  }
  const winListeners = {};
  const ctx = {
    console, Date: FakeDate, Math, JSON, setTimeout, clearTimeout,
    localStorage, sessionStorage, document,
    BroadcastChannel: FakeBroadcastChannel,
    FileReader: FakeFileReader,
    confirm: () => true,
    scrollTo() {},
    prompt: () => '测试者',
    addEventListener(type, fn) { winListeners[type] = fn; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx,
    appEl,
    docListeners,
    store,
    bcInstances,
    winListeners,
    advance(ms) { clockOffset += ms; },
    load(files) {
      files.forEach((f) => {
        const abs = path.join(ROOT, f);
        vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: f });
      });
    },
    html() { return appEl.innerHTML; },
    click(attrs) {
      const el = { getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null) };
      const fn = appEl.listeners.click || docListeners.click;
      fn({ target: { closest: () => el } });
    },
    withValues(vals, fn) {
      const orig = ctx.document.getElementById;
      const toast = { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
      ctx.document.getElementById = (id) => {
        if (id === 'app') return appEl;
        if (id === 'toast') return toast;
        if (Object.prototype.hasOwnProperty.call(vals, id)) return { value: vals[id] };
        return orig(id);
      };
      try { fn(); } finally { ctx.document.getElementById = orig; }
    }
  };
}

/* ---------------- 共盈生活 ---------------- */

function testLife() {
  console.log('\n共盈生活');
  const s = createStub();
  s.load([
    'apps/commongain-life/app.config.js',
    'apps/commongain-life/app-kit.js',
    'apps/commongain-life/seed.js',
    'apps/commongain-life/app.js'
  ]);

  const home = s.html();
  check('首页渲染', home.includes('身边小店，值得被看见') && home.includes('阿珍菜摊') && home.includes('阿福烧腊'));
  check('首页无 undefined/NaN', !home.includes('undefined') && !home.includes('NaN'));
  check('首页含合规脚注', home.includes('预演（税前）'));
  check('首页含底部导航', home.includes('bottom-nav'));

  s.click({ 'data-action': 'nav', 'data-tab': 'me' });
  check('我的页含使用者即所有者', s.html().includes('使用者即所有者') && s.html().includes('等额成员资格'));

  s.click({ 'data-action': 'open-rules' });
  check('规则页含不卖身份', s.html().includes('不卖身份') && s.html().includes('不按出资比例分配'));

  s.click({ 'data-action': 'nav', 'data-tab': 'feed' });
  check('体验页渲染', s.html().includes('e1') || s.html().includes('林阿姨'));

  s.click({ 'data-action': 'useful', 'data-id': 'e1' });
  const persisted = Object.keys(s.store).some((k) => k.indexOf('cg_life_') === 0);
  check('标记有用并写入本地存储', persisted && !!s.store.cg_life_useful_v1 && !!s.store.cg_life_contributions_v1);
}

/* ---------------- 共盈议事 ---------------- */

function testCouncil() {
  console.log('\n共盈议事');
  const s = createStub();
  s.load([
    'apps/commongain-council/app.config.js',
    'apps/commongain-council/app-kit.js',
    'apps/commongain-council/seed.js',
    'apps/commongain-council/app.js'
  ]);

  const home = s.html();
  check('首页渲染', home.includes('规则由参与者共同讨论') && home.includes('明确维护者任期与复核规则'));
  check('首页无 undefined', !home.includes('undefined'));
  check('状态标签齐全', home.includes('表决中') && home.includes('已通过') && home.includes('未通过'));
  check('首页显示三条轨道标签', home.includes('先求真再求同') && home.includes('求真轨') && home.includes('求同轨'));
  check('首页显示异议待回应与试点倒计时', home.includes('异议待回应') && home.includes('试点剩余'));
  check('状态持久化', Object.keys(s.store).includes('cg_council_state'));
  const saved0 = JSON.parse(s.store.cg_council_state);
  const p2seed = saved0.proposals.find((x) => x.id === 'p2');
  check('提案数据含分轨与异议字段', p2seed.kind === 'value' && Array.isArray(p2seed.minorityOpinions) && Array.isArray(p2seed.responses) && Array.isArray(p2seed.forecasts) && p2seed.metric === '' && typeof p2seed.scope === 'string');

  s.click({ 'data-action': 'open', 'data-id': 'p1' });
  check('打开提案详情', s.html().includes('要解决的问题') && s.html().includes('赞成票') && s.html().includes('9 / 至少 5'));
  check('详情含分轨字段、事前判断与少数派区块', s.html().includes('可证伪指标与复算方式') && s.html().includes('事前判断登记') && s.html().includes('少数派意见与回应') && s.html().includes('先求真再求同'));
  check('未达门槛异议不阻塞表决', s.html().includes('附议 1 / 门槛 2') && s.html().includes('未达门槛'));

  s.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'for' });
  check('投票生效并可改票', s.html().includes('10 / 至少 5') && s.html().includes('赞成 ✓'));

  s.withValues({ 'comment-input': '支持方案 A，纠错理由要具体。' }, () => s.click({ 'data-action': 'comment', 'data-id': 'p1' }));
  check('提案评论生效', s.html().includes('支持方案 A，纠错理由要具体。'));

  s.withValues({ 'forecast-input': '纠错上线 30 天内被采纳比例低于 35%' }, () => s.click({ 'data-action': 'add-forecast', 'data-id': 'p1' }));
  check('登记事前判断且不改变票数', s.html().includes('纠错上线 30 天内被采纳比例低于 35%') && s.html().includes('10 / 至少 5'));

  s.click({ 'data-action': 'close', 'data-id': 'p1' });
  check('达到门槛判定通过并进入试点', s.html().includes('已通过') && s.html().includes('达到门槛') && s.html().includes('试点中：至') && s.html().includes('到期自动失效'));

  const saved1 = JSON.parse(s.store.cg_council_state).proposals.find((x) => x.id === 'p1');
  check('通过后写入试点与日落字段', saved1.trialEndsAt > 0 && saved1.sunset === true && saved1.kind === 'mixed' && saved1.metric.length > 0 && saved1.forecasts.length === 2);

  s.advance(40 * 86400000);
  s.click({ 'data-action': 'nav', 'data-page': 'home' });
  s.click({ 'data-action': 'open', 'data-id': 'p1' });
  check('试点到期自动转试点复核', s.html().includes('试点复核') && s.html().includes('到期，自动转入复核') && s.html().includes('继续须重新确认'));
  s.advance(-40 * 86400000);

  s.click({ 'data-action': 'open', 'data-id': 'p2' });
  check('存在未回应门槛异议时提示并禁用表决', s.html().includes('存在 1 项未回应的门槛异议') && s.html().includes('已达标 · 待回应') && s.html().includes('disabled'));
  s.click({ 'data-action': 'close', 'data-id': 'p2' });
  check('未回应异议不得截止计票', s.html().includes('表决中') && !s.html().includes('未获得足够赞成票'));
  s.click({ 'data-action': 'vote', 'data-id': 'p2', 'data-vote': 'for' });
  check('未回应异议不得继续表决', s.html().includes('5 / 至少 7') && !s.html().includes('6 / 至少 7'));

  s.withValues({ 'resp-p2-o1': '接受：改为 14 天，并要求公开说明；其余保留。' }, () => s.click({ 'data-action': 'respond-objection', 'data-id': 'p2', 'data-oid': 'p2-o1' }));
  check('提案人回应后解除阻塞', s.html().includes('已回应') && s.html().includes('改为 14 天') && !s.html().includes('存在 1 项未回应的门槛异议'));
  s.click({ 'data-action': 'close', 'data-id': 'p2' });
  check('未达门槛判定未通过', s.html().includes('未通过') && s.html().includes('未获得足够赞成票'));

  s.click({ 'data-action': 'open', 'data-id': 'p3' });
  s.click({ 'data-action': 'vote', 'data-id': 'p3', 'data-vote': 'for' });
  s.click({ 'data-action': 'close', 'data-id': 'p3' });
  check('分配参数仅意见征集', s.html().includes('意见征集（非决议）') && s.html().includes('仅意见征集'));

  s.click({ 'data-action': 'open', 'data-id': 'p5' });
  check('技术提案不进入社区表决', s.html().includes('不进入社区表决') && !s.html().includes('模拟截止计票') && s.html().includes('求真轨') && s.html().includes('可证伪指标与复算方式'));

  s.click({ 'data-action': 'open', 'data-id': 'p4' });
  check('讨论阶段存在未回应门槛异议', s.html().includes('讨论阶段') && s.html().includes('存在 1 项未回应的门槛异议'));
  s.click({ 'data-action': 'start-vote', 'data-id': 'p4' });
  check('未回应异议不得进入表决', s.html().includes('讨论阶段') && !s.html().includes('表决中'));
  s.withValues({ 'resp-p4-o1': '接受：先只开放匿名讨论，提案继续实名，试运行 30 天后复盘。' }, () => s.click({ 'data-action': 'respond-objection', 'data-id': 'p4', 'data-oid': 'p4-o1' }));
  s.click({ 'data-action': 'start-vote', 'data-id': 'p4' });
  check('回应后进入表决', s.html().includes('表决中') && s.html().includes('普通决议：有效票简单多数'));

  s.withValues({ 'objection-input': '担心匿名身份被冒充，建议补充实名认证要求。' }, () => s.click({ 'data-action': 'add-objection', 'data-id': 'p4' }));
  check('新增异议自动记为 1 人附议且未达门槛', s.html().includes('担心匿名身份被冒充') && s.html().includes('附议 1 / 门槛 2'));

  s.click({ 'data-action': 'nav', 'data-page': 'create' });
  check('发起提案表单含分轨字段', s.html().includes('发起提案') && s.html().includes('f-metric') && s.html().includes('f-scope') && s.html().includes('试点天数'));

  const origGet = s.ctx.document.getElementById;
  const submitWith = (vals) => {
    s.ctx.document.getElementById = (id) => {
      if (id === 'app') return s.appEl;
      if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
      return { value: Object.prototype.hasOwnProperty.call(vals, id) ? vals[id] : '' };
    };
    s.docListeners.submit({ target: { id: 'proposal-form' }, preventDefault() {} });
    s.ctx.document.getElementById = origGet;
  };

  submitWith({
    'f-title': '缺指标的事实提案', 'f-cat': 'tech',
    'f-problem': '问题描述', 'f-solution': '方案描述', 'f-risk': '风险描述', 'f-review': '复盘描述', 'f-metric': ''
  });
  s.ctx.document.getElementById = origGet;
  check('fact 提案缺 metric 不得发布', s.html().includes('发起提案') && s.html().includes('f-metric') && !s.html().includes('缺指标的事实提案'));

  submitWith({
    'f-title': '缺范围的规则提案', 'f-cat': 'rule',
    'f-problem': '问题描述', 'f-solution': '方案描述', 'f-risk': '风险描述', 'f-review': '复盘描述', 'f-scope': ''
  });
  check('value 提案缺 scope 不得发布', s.html().includes('发起提案') && !s.html().includes('缺范围的规则提案'));

  submitWith({
    'f-title': '测试提案', 'f-cat': 'product',
    'f-problem': '问题描述', 'f-solution': '方案描述',
    'f-risk': '风险描述', 'f-review': '复盘描述',
    'f-metric': '试运行 30 天：指标 A 低于 B，按公开记录复算', 'f-scope': '受影响者为体验发布者',
    'f-rollback': '指标恶化即回滚', 'f-trial': '45'
  });
  check('新提案创建成功', s.html().includes('测试提案') && s.html().includes('讨论阶段') && s.html().includes('先求真再求同') && s.html().includes('试运行 30 天：指标 A 低于 B'));
  const created = JSON.parse(s.store.cg_council_state).proposals.find((x) => x.title === '测试提案');
  check('新提案写入轨道、指标、试点与回滚字段', !!created && created.kind === 'mixed' && created.trialDays === 45 && created.rollback === '指标恶化即回滚' && Array.isArray(created.minorityOpinions));

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  check('我的页含贡献分与提案', s.html().includes('贡献分（预演，非金额）') && s.html().includes('我发起的提案') && s.html().includes('测试提案'));
  check('我的页含使用者即所有者', s.html().includes('使用者即所有者') && s.html().includes('贡献分账资格'));

  s.click({ 'data-action': 'nav', 'data-page': 'rules' });
  check('规则页含决策分层与一人一票', s.html().includes('决策分层') && s.html().includes('一人一票'));
  check('规则页含决策分轨与少数派试点', s.html().includes('决策分轨') && s.html().includes('少数派意见与可逆试点') && s.html().includes('事前登记判断'));
  check('规则页含平台归谁', s.html().includes('平台归谁：使用者即所有者') && s.html().includes('不按出资或贡献加权票数'));
}

/* ---------------- 透明账本 ---------------- */

function testLedger() {
  console.log('\n透明账本');
  const s = createStub();
  s.load([
    'apps/commongain-ledger/app.config.js',
    'apps/commongain-ledger/app-kit.js',
    'apps/commongain-ledger/common-gain.js',
    'apps/commongain-ledger/seed.js',
    'apps/commongain-ledger/app.js'
  ]);

  const home = s.html();
  check('模拟页渲染', home.includes('每一笔分账，都能自己算一遍') && home.includes('阿珍') && home.includes('查看全部 36 人明细'));
  check('无 undefined/NaN', !home.includes('undefined') && !home.includes('NaN'));
  check('50k 拆分金额正确', home.includes('¥10,000.00') && home.includes('¥7,500.00') && home.includes('¥32,500.00'));
  check('合规与纳税声明', home.includes('预演（税前）') && home.includes('不承诺收益') && home.includes('依法纳税声明') && home.includes('永远支持国家发展'));
  check('参与者口径与共建者报酬', home.includes('参与者 = 使用平台的用户') && home.includes('发展基金 20%') && home.includes('开发与参与共建者的报酬从这里列支'));
  check('首页含使用者即所有者', home.includes('使用者即所有者'));
  check('36 人正常情景未触顶', home.includes('>36<') && !home.includes('封顶 3%'));

  s.click({ 'data-action': 'preset', 'data-amount': '100000' });
  check('预设 10 万重新计算', s.html().includes('¥65,000.00') && s.html().includes('¥20,000.00'));

  s.click({ 'data-action': 'scenario', 'data-scenario': 'super' });
  check('超级贡献者触发 3% 封顶', s.html().includes('封顶 3%') && s.html().includes('1. 阿珍'));
  check('权重合计仍为 100%', s.html().includes('100.00%'));
  check('税后合计标签', s.html().includes('代扣国家税收合计') && s.html().includes('税后合计（已扣国家税收）'));

  s.click({ 'data-action': 'nav', 'data-page': 'detail' });
  const detail = s.html();
  check('明细页渲染', detail.includes('分账明细') && detail.includes('CLEARING-001') && detail.includes('TAX_REMITTANCE') && detail.includes('阿雪'));
  check('两套报送口径', detail.includes('中国 · gross') && detail.includes('欧盟 DAC7 · net'));
  check('明细页含纳税声明', detail.includes('依法纳税声明') && detail.includes('已扣国家税收'));

  s.click({ 'data-action': 'nav', 'data-page': 'rules' });
  const rules = s.html();
  check('规则页八维权重', rules.includes('八维贡献权重') && rules.includes('×1.20'));
  check('规则页含参与者口径', rules.includes('只分给使用者') && rules.includes('开发与共建者的回报从这里出'));
  check('规则页含平台归谁', rules.includes('平台归谁：使用者即所有者') && rules.includes('开发与共建者'));

  s.ctx.document.getElementById = ((orig) => (id) => (id === 'app' ? s.appEl : (id === 'toast' ? { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' } : orig(id))))(s.ctx.document.getElementById);
  s.appEl.listeners.change({ target: { id: 'f-gross', value: '12345' } });
  s.click({ 'data-action': 'nav', 'data-page': 'sim' });
  check('手改毛收入生效', s.html().includes('12345'));
}

/* ---------------- 共盈沟通 ---------------- */

function testChat() {
  console.log('\n共盈沟通');
  const s = createStub();
  s.load([
    'apps/commongain-chat/app.config.js',
    'apps/commongain-chat/app-kit.js',
    'apps/commongain-chat/seed.js',
    'apps/commongain-chat/app.js'
  ]);

  const home = s.html();
  check('消息列表渲染', home.includes('阿禾') && home.includes('共盈生活·共建群') && home.includes('群聊 · 6 人'));
  check('消息列表无 undefined/NaN', !home.includes('undefined') && !home.includes('NaN'));
  check('未读数与合规脚注', home.includes('当前有 5 条未读') && home.includes('预演（税前）') && home.includes('不会真正发送'));
  check('底部导航含消息/通讯录/广场/我', home.includes('消息') && home.includes('通讯录') && home.includes('广场') && home.includes('bottom-nav'));
  check('状态持久化', Object.keys(s.store).includes('cg_chat_state'));

  s.click({ 'data-action': 'open-chat', 'data-id': 'c1' });
  check('打开单聊并清未读', s.html().includes('周末有空一起去看看吗') && s.html().includes('msg-me') && !s.html().includes('当前有 5 条未读'));

  s.ctx.document.getElementById = ((orig) => (id) => {
    if (id === 'app') return s.appEl;
    if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
    if (id === 'msg-input') return { value: '周末我来拍照片' };
    return orig(id);
  })(s.ctx.document.getElementById);
  s.click({ 'data-action': 'send', 'data-id': 'c1' });
  check('发送消息写入本机并记贡献', s.html().includes('周末我来拍照片') && s.store.cg_chat_state.includes('周末我来拍照片'));

  s.click({ 'data-action': 'nav', 'data-page': 'chats' });
  s.click({ 'data-action': 'open-chat', 'data-id': 'c3' });
  check('群聊展示公告与成员数', s.html().includes('群公告') && s.html().includes('本周主题') && s.html().includes('群聊 · 6 人') && s.html().includes('sender'));

  s.click({ 'data-action': 'nav', 'data-page': 'contacts' });
  const contacts = s.html();
  check('通讯录含好友申请与推荐', contacts.includes('新的朋友') && contacts.includes('小雨') && contacts.includes('推荐共建者') && contacts.includes('我的好友（6）'));

  s.click({ 'data-action': 'accept', 'data-id': 'xiaoyu' });
  check('接受好友申请生效', s.html().includes('我的好友（7）') && s.html().includes('小雨'));

  s.click({ 'data-action': 'add-friend', 'data-id': 'afu' });
  check('添加推荐共建者为好友', s.html().includes('我的好友（8）') && s.html().includes('阿福'));

  s.click({ 'data-action': 'open-profile', 'data-id': 'ahe' });
  check('好友主页渲染', s.html().includes('共盈生活共建者') && s.html().includes('发消息') && s.html().includes('共同群聊') && s.html().includes('阿珍菜摊'));

  s.click({ 'data-action': 'start-chat', 'data-id': 'afu' });
  check('从主页发起新会话', !s.html().includes('共同群聊') && s.html().includes('说点什么') && s.html().includes('还没有消息，说第一句吧'));

  s.click({ 'data-action': 'nav', 'data-page': 'discover' });
  const discover = s.html();
  check('广场动态渲染', discover.includes('阿珍菜摊把每样菜的产地和价格写在黑板上') && discover.includes('♡ 赞') && discover.includes('没有算法推荐'));

  s.click({ 'data-action': 'like', 'data-id': 'm1' });
  check('点赞生效并持久化', s.html().includes('♥ 已赞 3') && s.store.cg_chat_state.includes('共建者-0421'));

  s.ctx.document.getElementById = ((orig) => (id) => {
    if (id === 'app') return s.appEl;
    if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
    if (id === 'cmt-m1') return { value: '黑板价目表值得推广' };
    if (id === 'moment-input') return { value: '今天去阿珍菜摊核对了一下价目表，和黑板上写的一致。' };
    return orig(id);
  })(s.ctx.document.getElementById);
  s.click({ 'data-action': 'comment-moment', 'data-id': 'm1' });
  check('评论动态生效', s.html().includes('黑板价目表值得推广') && s.html().includes('2 条评论'));
  s.click({ 'data-action': 'post-moment' });
  check('发布动态生效', s.html().includes('今天去阿珍菜摊核对了一下价目表') && s.html().includes('共建者-0421'));

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  const me = s.html();
  check('我的页含使用者即所有者', me.includes('使用者即所有者') && me.includes('等额成员资格') && me.includes('贡献分账资格'));
  check('我的页含贡献记录与我的动态', me.includes('贡献记录') && me.includes('我的动态') && me.includes('今天去阿珍菜摊核对了一下价目表'));

  s.click({ 'data-action': 'nav', 'data-page': 'rules' });
  const rules = s.html();
  check('规则页含明确不做与平台归谁', rules.includes('不搞多级分销') && rules.includes('不替代任何现有通讯工具') && rules.includes('平台归谁：使用者即所有者'));
}

/* ---------------- 共盈沟通 P0 社交完整版 ---------------- */

function testChatP0() {
  console.log('\n共盈沟通 · P0 社交完整版');
  const s = createStub();
  s.load([
    'apps/commongain-chat/app.config.js',
    'apps/commongain-chat/app-kit.js',
    'apps/commongain-chat/seed.js',
    'apps/commongain-chat/app.js'
  ]);

  check('顶栏显示当前身份', s.html().includes('当前身份：共建者-0421'));
  check('已初始化实时同步通道', s.bcInstances.length === 1 && s.bcInstances[0].name === 'cg_chat_sync_cg_chat_' && typeof s.winListeners.storage === 'function');

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  check('我页含身份切换列表', s.html().includes('身份切换（本机多身份模拟）') && s.html().includes('阿禾') && s.html().includes('当前'));

  s.click({ 'data-action': 'switch-actor', 'data-id': 'ahe' });
  check('切换到阿禾身份', s.html().includes('当前身份：阿禾') && s.html().includes('演示身份'));

  s.click({ 'data-action': 'nav', 'data-page': 'chats' });
  check('按参与者过滤会话', s.html().includes('共盈生活·共建群') && !s.html().includes('议事讨论群'));

  s.click({ 'data-action': 'open-chat', 'data-id': 'c1' });
  check('以阿禾视角打开会话', s.html().includes('msg-me') && s.html().includes('以 阿禾 的身份'));

  const input = { value: '我周六上午有空' };
  s.ctx.document.getElementById = ((orig) => (id) => {
    if (id === 'app') return s.appEl;
    if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
    if (id === 'msg-input') return input;
    return orig(id);
  })(s.ctx.document.getElementById);
  s.click({ 'data-action': 'send', 'data-id': 'c1' });
  check('切换身份后发言署名该身份', s.html().includes('我周六上午有空') && s.store.cg_chat_state.includes('"from":"ahe"'));

  let st = JSON.parse(s.store.cg_chat_state);
  let chat = st.chats.find((c) => c.id === 'c1');
  const sentId = chat.messages[chat.messages.length - 1].id;
  s.click({ 'data-action': 'recall', 'data-id': sentId });
  check('2 分钟内可撤回自己的消息', s.html().includes('已撤回一条消息') && !s.html().includes('我周六上午有空'));

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  s.click({ 'data-action': 'switch-actor', 'data-id': 'me' });
  s.click({ 'data-action': 'nav', 'data-page': 'chats' });
  check('切回主身份恢复全部会话', s.html().includes('议事讨论群'));
  s.click({ 'data-action': 'open-chat', 'data-id': 'c1' });
  check('已读回执：对方打开过后显示已读', s.html().includes('receipt read') && s.html().includes('已读'));

  s.click({ 'data-action': 'reply', 'data-id': 'c1-m2' });
  check('引用条出现', s.html().includes('reply-bar') && s.html().includes('引用 阿禾') && s.html().includes('周末有空一起去看看吗'));
  input.value = '同意，上午九点集合';
  s.click({ 'data-action': 'send', 'data-id': 'c1' });
  check('发送带引用的消息', s.html().includes('class="quote"') && s.html().includes('同意，上午九点集合'));

  /* 图片消息 */
  s.appEl.listeners.change({ target: { id: 'img-file', files: [{ name: 'price.png', type: 'image/png', size: 2048 }] } });
  check('发送图片消息', s.html().includes('msg-img') && s.html().includes('data:image/png;base64,AAAA') && s.store.cg_chat_state.includes('"type":"image"'));

  /* 群聊工具与 @ */
  s.click({ 'data-action': 'nav', 'data-page': 'chats' });
  s.click({ 'data-action': 'open-chat', 'data-id': 'c3' });
  input.value = '';
  s.click({ 'data-action': 'mention', 'data-id': 'ahe' });
  check('@按钮插入成员名', input.value === '@阿禾 ');
  input.value = '@共建者-0421 周六上午九点集合';
  s.click({ 'data-action': 'send', 'data-id': 'c3' });
  check('@自己高亮显示', s.html().includes('class="mention"') && s.html().includes('@共建者-0421'));

  s.click({ 'data-action': 'panel', 'data-panel': 'chain' });
  s.withValues({ 'chain-title': '周末去核对价目表', 'chain-first': '我带相机' }, () => s.click({ 'data-action': 'submit-chain', 'data-id': 'c3' }));
  check('发起群接龙', s.html().includes('群接龙') && s.html().includes('周末去核对价目表') && s.html().includes('1. 共建者-0421') && s.html().includes('我带相机'));

  s.click({ 'data-action': 'panel', 'data-panel': 'poll' });
  s.withValues({ 'poll-question': '周末几点集合？', 'poll-options': '上午 9 点 / 下午 3 点' }, () => s.click({ 'data-action': 'submit-poll', 'data-id': 'c3' }));
  check('发起群投票', s.html().includes('群投票') && s.html().includes('周末几点集合？') && s.html().includes('上午 9 点') && s.html().includes('下午 3 点'));

  st = JSON.parse(s.store.cg_chat_state);
  chat = st.chats.find((c) => c.id === 'c3');
  const pollId = chat.messages.filter((m) => m.type === 'poll').pop().id;
  s.click({ 'data-action': 'vote-poll', 'data-id': pollId, 'data-opt': 'o1' });
  check('投票并显示票数', s.html().includes('上午 9 点 ✓') && s.html().includes('1 票'));
  s.click({ 'data-action': 'vote-poll', 'data-id': pollId, 'data-opt': 'o2' });
  st = JSON.parse(s.store.cg_chat_state);
  chat = st.chats.find((c) => c.id === 'c3');
  const poll = chat.messages.filter((m) => m.type === 'poll').pop();
  check('可改票且一人一票', poll.options[0].votes.length === 0 && poll.options[1].votes.length === 1 && s.html().includes('下午 3 点 ✓'));

  s.click({ 'data-action': 'panel', 'data-panel': 'notice' });
  s.withValues({ 'notice-input': '新公告：周末核对价目表，不发广告、不刷好评。' }, () => s.click({ 'data-action': 'submit-notice', 'data-id': 'c3' }));
  check('编辑群公告生效', s.html().includes('新公告：周末核对价目表') && s.store.cg_chat_state.includes('不发广告、不刷好评'));

  /* 另一身份参与接龙 */
  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  s.click({ 'data-action': 'switch-actor', 'data-id': 'ahe' });
  s.click({ 'data-action': 'nav', 'data-page': 'chats' });
  s.click({ 'data-action': 'open-chat', 'data-id': 'c3' });
  const chainId = JSON.parse(s.store.cg_chat_state).chats.find((c) => c.id === 'c3').messages.filter((m) => m.type === 'chain').pop().id;
  s.click({ 'data-action': 'join-chain', 'data-id': chainId });
  check('另一身份参与接龙', s.html().includes('2. 阿禾') && s.html().includes('已接龙'));

  /* 同机多标签页实时同步 */
  const remote = JSON.parse(s.store.cg_chat_state);
  remote.chats.find((c) => c.id === 'c3').messages.push({ id: 'c3-remote1', from: 'linjian', text: '另一标签页发来的消息', type: 'text', at: Date.now(), readBy: ['linjian'] });
  s.store.cg_chat_state = JSON.stringify(remote);
  s.bcInstances[0].onmessage({ data: { t: 'state' } });
  check('另一标签页写入后本页实时刷新', s.html().includes('另一标签页发来的消息'));
  check('本页发送会向同步通道广播', s.bcInstances[0].sent.length > 0);
}

/* ---------------- 运行 ---------------- */

testLife();
testCouncil();
testLedger();
testChat();
testChatP0();

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
if (failed > 0) process.exit(1);
