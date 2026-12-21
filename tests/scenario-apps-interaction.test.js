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

  const ctx = {
    console, Date, Math, JSON, setTimeout, clearTimeout,
    localStorage, document,
    confirm: () => true,
    scrollTo() {},
    prompt: () => '测试者'
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx,
    appEl,
    docListeners,
    store,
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
  check('状态持久化', Object.keys(s.store).includes('cg_council_state'));

  s.click({ 'data-action': 'open', 'data-id': 'p1' });
  check('打开提案详情', s.html().includes('要解决的问题') && s.html().includes('赞成票') && s.html().includes('9 / 至少 5'));

  s.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'for' });
  check('投票生效并可改票', s.html().includes('10 / 至少 5') && s.html().includes('赞成 ✓'));

  s.click({ 'data-action': 'close', 'data-id': 'p1' });
  check('达到门槛判定通过', s.html().includes('已通过') && s.html().includes('达到门槛'));

  s.click({ 'data-action': 'open', 'data-id': 'p2' });
  s.click({ 'data-action': 'close', 'data-id': 'p2' });
  check('未达门槛判定未通过', s.html().includes('未通过') && s.html().includes('未获得足够赞成票'));

  s.click({ 'data-action': 'open', 'data-id': 'p3' });
  s.click({ 'data-action': 'vote', 'data-id': 'p3', 'data-vote': 'for' });
  s.click({ 'data-action': 'close', 'data-id': 'p3' });
  check('分配参数仅意见征集', s.html().includes('意见征集（非决议）') && s.html().includes('仅意见征集'));

  s.click({ 'data-action': 'open', 'data-id': 'p5' });
  check('技术提案不进入社区表决', s.html().includes('不进入社区表决') && !s.html().includes('模拟截止计票'));

  s.click({ 'data-action': 'nav', 'data-page': 'create' });
  check('发起提案表单', s.html().includes('发起提案') && s.html().includes('f-problem'));

  const vals = {
    'f-title': '测试提案', 'f-cat': 'product',
    'f-problem': '问题描述', 'f-solution': '方案描述',
    'f-risk': '风险描述', 'f-review': '复盘描述'
  };
  const origGet = s.ctx.document.getElementById;
  s.ctx.document.getElementById = (id) => {
    if (id === 'app') return s.appEl;
    if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
    return { value: Object.prototype.hasOwnProperty.call(vals, id) ? vals[id] : '' };
  };
  s.docListeners.submit({ target: { id: 'proposal-form' }, preventDefault() {} });
  s.ctx.document.getElementById = origGet;
  check('新提案创建成功', s.html().includes('测试提案') && s.html().includes('讨论阶段'));

  s.click({ 'data-action': 'nav', 'data-page': 'me' });
  check('我的页含贡献分与提案', s.html().includes('贡献分（预演，非金额）') && s.html().includes('我发起的提案') && s.html().includes('测试提案'));
  check('我的页含使用者即所有者', s.html().includes('使用者即所有者') && s.html().includes('贡献分账资格'));

  s.click({ 'data-action': 'nav', 'data-page': 'rules' });
  check('规则页含决策分层与一人一票', s.html().includes('决策分层') && s.html().includes('一人一票'));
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

/* ---------------- 运行 ---------------- */

testLife();
testCouncil();
testLedger();
testChat();

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
if (failed > 0) process.exit(1);
