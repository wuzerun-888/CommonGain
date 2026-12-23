#!/usr/bin/env node
/* 统一 APP（apps/commongain）静态 + DOM 桩交互测试（零依赖）
 * 用法：node tests/unified-app.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const APP_DIR = path.join(ROOT, 'apps/commongain');

let passed = 0;
let failed = 0;
function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}

/* ---------------- 静态校验 ---------------- */

console.log('统一 APP 静态校验');
const FORBIDDEN = ['分红', '股息', '原始股', '稳赚', '保本', '避税', '割韭菜', '颠覆', '打倒', '股份', '股东', '人人获利'];
const read = (f) => { try { return fs.readFileSync(path.join(APP_DIR, f), 'utf8'); } catch (e) { return null; } };

const cfg = require(path.join(APP_DIR, 'app.config.js'));
check('配置字段齐全', cfg.id === 'commongain' && cfg.name === '共盈' && cfg.type === 'app' && /^cg_[a-z0-9]+_$/.test(cfg.storagePrefix));
check('合规声明含预演与不承诺', cfg.compliance.includes('预演') && cfg.compliance.includes('不承诺'));

const required = ['index.html', 'app.config.js', 'app.js', 'styles.css', 'app-kit.css', 'app-kit.js', 'common-gain.js', 'manifest.webmanifest', 'icon.svg', 'README.md'];
for (const f of required) check('存在文件 ' + f, fs.existsSync(path.join(APP_DIR, f)));

for (const f of ['app-kit.css', 'app-kit.js']) {
  const src = fs.readFileSync(path.join(ROOT, 'shared/app-kit', f), 'utf8');
  check(f + ' 与 shared/app-kit 一致', read(f) === src);
}
check('common-gain.js 与 shared/sdk/browser 一致',
  read('common-gain.js') === fs.readFileSync(path.join(ROOT, 'shared/sdk/browser/common-gain.js'), 'utf8'));

const allText = ['index.html', 'app.config.js', 'app.js', 'styles.css', 'README.md'].map((f) => read(f) || '').join('\n');
for (const w of FORBIDDEN) check('无禁用词「' + w + '」', !allText.includes(w));
check('无外部链接', !/https?:\/\//i.test(allText));
const html = read('index.html') || '';
check('index.html 含 #app 与 manifest', html.includes('id="app"') && html.includes('manifest.webmanifest'));
for (const asset of ['styles.css', 'app-kit.css', 'app.config.js', 'app-kit.js', 'common-gain.js', 'seed.js', 'app.js']) {
  check('index.html 引用 ' + asset, html.includes(asset));
}

/* ---------------- 交互测试 ---------------- */

function createStub() {
  const store = {};
  let clockOffset = 0;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [RealDate.now() + clockOffset])); }
    static now() { return RealDate.now() + clockOffset; }
  }
  let quotaFail = false;
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { if (quotaFail) throw new Error('QuotaExceededError'); store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const appEl = { innerHTML: '', listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } };
  const toastHistory = [];
  let toastText = '';
  const toastEl = {
    classList: { add() {}, remove() {} }, setAttribute() {},
    get textContent() { return toastText; },
    set textContent(v) { toastText = String(v); toastHistory.push(toastText); }
  };
  const document = {
    getElementById(id) {
      if (id === 'app') return appEl;
      if (id === 'toast') return toastEl;
      return null;
    },
    addEventListener() {},
    querySelectorAll() { return []; },
    createElement() { return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' }; },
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
    readAsDataURL() { this.result = 'data:image/png;base64,BBBB'; if (this.onload) this.onload(); }
    readAsText(file) { this.result = file && file._text ? file._text : ''; if (this.onload) this.onload(); }
  }
  const winListeners = {};
  const ctx = {
    console, Date: FakeDate, Math, JSON, setTimeout, clearTimeout, localStorage, sessionStorage, document,
    BroadcastChannel: FakeBroadcastChannel, FileReader: FakeFileReader,
    confirm: () => true, scrollTo() {}, prompt: () => '测试者',
    addEventListener(type, fn) { winListeners[type] = fn; }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx, appEl, store, bcInstances, winListeners, toastEl, toastHistory,
    failQuota(on) { quotaFail = !!on; },
    advance(ms) { clockOffset += ms; },
    html() { return appEl.innerHTML; },
    load(files) {
      files.forEach((f) => {
        const abs = path.resolve(ROOT, f);
        vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: f });
      });
    },
    click(attrs) {
      const el = { getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null) };
      appEl.listeners.click({ target: { closest: () => el } });
    },
    withValues(vals, fn) {
      const orig = ctx.document.getElementById;
      ctx.document.getElementById = (id) => {
        if (id === 'app') return appEl;
        if (id === 'toast') return toastEl;
        if (Object.prototype.hasOwnProperty.call(vals, id)) return { value: vals[id] };
        return orig(id);
      };
      try { fn(); } finally { ctx.document.getElementById = orig; }
    }
  };
}

console.log('\n统一 APP 交互');
const s = createStub();
s.load([
  'apps/commongain/app.config.js',
  'apps/commongain/app-kit.js',
  'apps/commongain/common-gain.js',
  'apps/commongain/seed.js',
  'apps/commongain/app.js'
]);

const home = s.html();
check('首页渲染四大模块', home.includes('你好，共建者-0421') && home.includes('电商生态') && home.includes('信息生态') && home.includes('协同治理') && home.includes('信任基础设施') && home.includes('透明账本'));
s.click({ 'data-action': 'nav', 'data-id': 'life', 'data-page': 'life' });
check('点击首页模块卡进入生活', s.html().includes('<h1>生活</h1>') && s.html().includes('nav-item active') && !s.html().includes('边界与规则</h1>'));
s.click({ 'data-action': 'nav', 'data-page': 'home' });
check('模块卡标题使用短名', !home.includes('共盈生活') && !home.includes('共盈沟通') && !home.includes('共盈议事') && home.includes('电商生态'));
check('首页无 undefined/NaN', !home.includes('undefined') && !home.includes('NaN'));
check('首页含成员资格与合规脚注', home.includes('等额成员资格') && home.includes('CG-000421') && home.includes('预演（税前）'));
check('首页首屏有「我是所有者」理念卡（一人一份 / 一人一票 / 按贡献分 + 红线）', home.includes('我是所有者') && home.includes('一人一份') && home.includes('一人一票') && home.includes('按贡献分') && home.includes('不是股票、证券或出资凭证') && home.includes('data-page="council"'));
check('底部导航 5 项', ['首页', '生活', '沟通', '议事', '我的'].every((t) => home.includes('>' + t + '<')));
check('状态持久化到 cg_app_state', !!s.store.cg_app_state);

/* 生活模块 */
s.click({ 'data-action': 'nav', 'data-page': 'life' });
check('生活体验列表渲染', s.html().includes('阿珍菜摊') && s.html().includes('阿福烧腊') && s.html().includes('分享真实体验'));
s.click({ 'data-action': 'useful', 'data-id': 'e1' });
check('标记有用生效并记贡献', s.html().includes('已标记有用 · 13'));
s.click({ 'data-action': 'nav', 'data-page': 'publish' });
s.withValues({ 'f-shop': 's9', 'f-exp-text': '下午四点去买的蜜汁叉烧，皮脆肉厚，双拼选了烧肉，价格和门口写的一致。' }, () => {
  s.click({ 'data-action': 'submit-exp' });
});
check('发布体验生效', s.html().includes('下午四点去买的蜜汁叉烧') && s.store.cg_app_state.includes('发布真实体验'));

/* 沟通模块 */
s.click({ 'data-action': 'nav', 'data-page': 'chat' });
check('消息列表渲染', s.html().includes('共盈生活·共建群') && s.html().includes('群聊 · 6 人'));
s.click({ 'data-action': 'open-chat', 'data-id': 'c1' });
check('打开单聊', s.html().includes('周末有空一起去看看吗'));
s.withValues({ 'msg-input': '周末我来拍照片' }, () => s.click({ 'data-action': 'send', 'data-id': 'c1' }));
check('发送消息写入本机', s.html().includes('周末我来拍照片') && s.store.cg_app_state.includes('周末我来拍照片'));
s.click({ 'data-action': 'chat-tab', 'data-tab': 'contacts' });
check('通讯录含好友申请', s.html().includes('新的朋友') && s.html().includes('小雨'));
s.click({ 'data-action': 'accept', 'data-id': 'xiaoyu' });
check('接受好友申请', s.html().includes('我的好友（7）'));
s.click({ 'data-action': 'open-friend', 'data-id': 'ahe' });
check('好友主页', s.html().includes('共盈生活共建者') && s.html().includes('发消息'));
s.click({ 'data-action': 'chat-tab', 'data-tab': 'moments' });
check('广场动态渲染', s.html().includes('阿珍菜摊把每样菜的产地和价格写在黑板上'));
s.click({ 'data-action': 'like', 'data-id': 'm1' });
check('点赞生效', s.html().includes('♥ 已赞 3'));
s.withValues({ 'cmt-m1': '黑板价目表值得推广', 'moment-input': '今天去阿珍菜摊核对了一下价目表，和黑板上写的一致。' }, () => {
  s.click({ 'data-action': 'comment-moment', 'data-id': 'm1' });
  s.click({ 'data-action': 'post-moment' });
});
check('评论与发布动态生效', s.html().includes('黑板价目表值得推广') && s.html().includes('今天去阿珍菜摊核对了一下价目表'));

/* 议事模块（含治理决策精度 P1） */
s.click({ 'data-action': 'nav', 'data-page': 'council' });
check('提案列表渲染', s.html().includes('在共盈生活里增加「体验纠错」公开记录') && s.html().includes('表决中') && s.html().includes('发起提案'));
check('提案列表显示轨道与异议/试点提示', s.html().includes('先求真再求同') && s.html().includes('求真轨') && s.html().includes('求同轨') && s.html().includes('异议待回应') && s.html().includes('试点剩余'));
s.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
check('提案详情渲染', s.html().includes('要解决的问题') && s.html().includes('9 / 至少 5'));
check('详情含分轨字段、事前判断与少数派区块', s.html().includes('可证伪指标与复算方式') && s.html().includes('事前判断登记') && s.html().includes('少数派意见与回应') && s.html().includes('事前判断登记（记分定发言权，不加票）'));
s.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'for' });
check('表决生效并可改票', s.html().includes('10 / 至少 5') && s.html().includes('赞成 ✓'));
s.withValues({ 'comment-input': '支持方案 A，纠错理由要具体。' }, () => s.click({ 'data-action': 'comment-proposal', 'data-id': 'p1' }));
check('提案评论生效', s.html().includes('支持方案 A，纠错理由要具体。'));
s.withValues({ 'forecast-input': '纠错上线 30 天内被采纳比例低于 35%' }, () => s.click({ 'data-action': 'add-forecast', 'data-id': 'p1' }));
check('登记事前判断不改变票数', s.html().includes('纠错上线 30 天内被采纳比例低于 35%') && s.html().includes('10 / 至少 5'));
s.click({ 'data-action': 'close-proposal', 'data-id': 'p1' });
check('模拟截止计票并进入试点', s.html().includes('已通过') && s.html().includes('试运行结论仅') && s.html().includes('试点中：至') && s.html().includes('到期自动失效'));
const p1saved = JSON.parse(s.store.cg_app_state).council.proposals.find((x) => x.id === 'p1');
check('通过后写入试点、日落与分轨字段', p1saved.kind === 'mixed' && p1saved.metric.length > 0 && p1saved.trialEndsAt > 0 && p1saved.sunset === true && p1saved.forecasts.length === 2 && Array.isArray(p1saved.minorityOpinions) && Array.isArray(p1saved.responses));
s.advance(40 * 86400000);
s.click({ 'data-action': 'nav', 'data-page': 'council' });
s.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
check('试点到期自动转试点复核', s.html().includes('试点复核') && s.html().includes('到期，自动转入复核') && s.html().includes('继续须重新确认'));
s.advance(-40 * 86400000);

s.click({ 'data-action': 'nav', 'data-page': 'council' });
s.click({ 'data-action': 'open-proposal', 'data-id': 'p2' });
check('未回应门槛异议禁用表决并提示', s.html().includes('存在 1 项未回应的门槛异议') && s.html().includes('已达标 · 待回应') && s.html().includes('disabled'));
s.click({ 'data-action': 'vote', 'data-id': 'p2', 'data-vote': 'for' });
check('未回应异议不得继续表决', s.html().includes('5 / 至少 7') && !s.html().includes('6 / 至少 7'));
s.click({ 'data-action': 'close-proposal', 'data-id': 'p2' });
check('未回应异议不得截止计票', s.html().includes('表决中') && !s.html().includes('未获得足够赞成票'));
s.withValues({ 'resp-p2-o1': '接受：改为 14 天，并要求公开说明；其余保留。' }, () => s.click({ 'data-action': 'respond-objection', 'data-id': 'p2', 'data-oid': 'p2-o1' }));
check('提案人回应后解除阻塞', s.html().includes('已回应') && s.html().includes('改为 14 天') && !s.html().includes('存在 1 项未回应的门槛异议'));
s.click({ 'data-action': 'close-proposal', 'data-id': 'p2' });
check('未达门槛判定未通过', s.html().includes('未通过') && s.html().includes('试运行结论仅作社区记录') && s.html().includes('5 / 至少 7'));

s.click({ 'data-action': 'nav', 'data-page': 'council' });
s.click({ 'data-action': 'open-proposal', 'data-id': 'p4' });
check('讨论中提案存在未回应门槛异议', s.html().includes('讨论阶段') && s.html().includes('存在 1 项未回应的门槛异议'));
s.click({ 'data-action': 'start-vote', 'data-id': 'p4' });
check('未回应异议不得进入表决', s.html().includes('讨论阶段') && !s.html().includes('表决中'));
s.withValues({ 'resp-p4-o1': '接受：先只开放匿名讨论，提案继续实名，试运行 30 天后复盘。' }, () => s.click({ 'data-action': 'respond-objection', 'data-id': 'p4', 'data-oid': 'p4-o1' }));
s.click({ 'data-action': 'start-vote', 'data-id': 'p4' });
check('回应后进入表决', s.html().includes('表决中') && s.html().includes('普通决议：有效票简单多数'));
s.withValues({ 'objection-input': '担心匿名身份被冒充，建议补充实名认证要求。' }, () => s.click({ 'data-action': 'add-objection', 'data-id': 'p4' }));
check('新增异议自动记为 1 人附议且未达门槛', s.html().includes('担心匿名身份被冒充') && s.html().includes('附议 1 / 门槛 2'));

s.click({ 'data-action': 'nav', 'data-page': 'proposal-new' });
check('发起提案表单含分轨字段', s.html().includes('f-metric') && s.html().includes('f-scope') && s.html().includes('试点天数'));
s.withValues({ 'f-title': '缺指标事实提案', 'f-cat': 'tech', 'f-problem': '问题', 'f-solution': '方案', 'f-risk': '风险', 'f-review': '复盘' }, () => {
  s.click({ 'data-action': 'submit-proposal' });
});
check('fact 提案缺 metric 不得发布', s.html().includes('发起提案') && s.html().includes('f-metric') && !s.html().includes('缺指标事实提案'));
s.withValues({ 'f-title': '测试提案', 'f-cat': 'product', 'f-problem': '问题', 'f-solution': '方案', 'f-risk': '风险', 'f-review': '复盘' }, () => {
  s.click({ 'data-action': 'submit-proposal' });
});
check('混合提案缺 metric 不得发布', s.html().includes('发起提案') && !s.html().includes('测试提案'));
s.withValues({
  'f-title': '测试提案', 'f-cat': 'product', 'f-problem': '问题', 'f-solution': '方案', 'f-risk': '风险', 'f-review': '复盘',
  'f-metric': '试点 30 天看指标 A 是否低于 B，按公开记录复算', 'f-rollback': '指标恶化即回滚', 'f-trial': '45'
}, () => {
  s.click({ 'data-action': 'submit-proposal' });
});
check('发起提案生效', s.html().includes('测试提案') && s.html().includes('讨论中') && s.html().includes('先求真再求同') && s.html().includes('试点 30 天看指标 A'));
const newP = JSON.parse(s.store.cg_app_state).council.proposals.find((x) => x.title === '测试提案');
check('新提案写入分轨、试点与回滚字段', !!newP && newP.kind === 'mixed' && newP.trialDays === 45 && newP.rollback === '指标恶化即回滚' && Array.isArray(newP.forecasts) && Array.isArray(newP.minorityOpinions));

/* 透明账本 */
s.click({ 'data-action': 'open-ledger' });
const ledger = s.html();
check('账本 5 万拆分正确', ledger.includes('¥10,000.00') && ledger.includes('¥7,500.00') && ledger.includes('¥32,500.00'));
check('账本含纳税声明与发展基金口径', ledger.includes('依法纳税声明') && ledger.includes('永远支持国家发展') && ledger.includes('发展基金 20%') && ledger.includes('参与者 = 使用平台的用户'));
s.click({ 'data-action': 'ledger-preset', 'data-amount': '100000' });
check('预设 10 万重算', s.html().includes('¥65,000.00') && s.html().includes('¥20,000.00'));
s.click({ 'data-action': 'ledger-scenario', 'data-scenario': 'super' });
check('超级贡献者触发 3% 封顶', s.html().includes('封顶 3%') && s.html().includes('100.00%'));
s.withValues({ 'f-gross': '12345' }, () => s.click({ 'data-action': 'set-gross' }));
check('手改毛收入重算', s.html().includes('12345'));

/* 我的与规则 */
s.click({ 'data-action': 'nav', 'data-page': 'me' });
check('我的页含使用者即所有者与贡献记录', s.html().includes('使用者即所有者') && s.html().includes('等额成员资格') && s.html().includes('贡献分账资格') && s.html().includes('贡献记录') && s.html().includes('测试提案'));
s.click({ 'data-action': 'nav', 'data-page': 'rules' });
check('规则页含平台归谁与红线', s.html().includes('平台归谁：使用者即所有者') && s.html().includes('一个 APP、两大生态') && s.html().includes('不搞多级分销'));

/* 沟通 P0 社交完整版（独立桩） */
console.log('\n统一 APP 沟通 · P0 社交完整版');
const s2 = createStub();
s2.load([
  'apps/commongain/app.config.js',
  'apps/commongain/app-kit.js',
  'apps/commongain/common-gain.js',
  'apps/commongain/seed.js',
  'apps/commongain/app.js'
]);
check('统一 APP 顶栏显示当前身份', s2.html().includes('当前身份：共建者-0421'));
check('统一 APP 初始化同步通道', s2.bcInstances.length === 1 && s2.bcInstances[0].name === 'cg_chat_sync_cg_app_');
s2.click({ 'data-action': 'nav', 'data-page': 'me' });
check('我的页含身份切换', s2.html().includes('身份切换（本机多身份模拟）') && s2.html().includes('阿禾'));
s2.click({ 'data-action': 'switch-actor', 'data-id': 'ahe' });
check('切换为阿禾身份', s2.html().includes('当前身份：阿禾'));
s2.click({ 'data-action': 'nav', 'data-page': 'chat' });
check('按身份过滤会话', s2.html().includes('共盈生活·共建群') && !s2.html().includes('议事讨论群'));
s2.click({ 'data-action': 'open-chat', 'data-id': 'c1' });
check('阿禾视角会话与输入提示', s2.html().includes('以 阿禾 的身份') && s2.html().includes('msg-me'));
const i2 = { value: '周六早上九点集合' };
s2.ctx.document.getElementById = ((orig) => (id) => {
  if (id === 'app') return s2.appEl;
  if (id === 'toast') return { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
  if (id === 'msg-input') return i2;
  return orig(id);
})(s2.ctx.document.getElementById);
s2.click({ 'data-action': 'send', 'data-id': 'c1' });
check('阿禾发言署名阿禾', s2.html().includes('周六早上九点集合') && s2.store.cg_app_state.includes('"from":"ahe"'));
let st2 = JSON.parse(s2.store.cg_app_state);
let c2 = st2.chat.chats.find((c) => c.id === 'c1');
let lastId = c2.messages[c2.messages.length - 1].id;
s2.click({ 'data-action': 'recall', 'data-id': lastId });
check('统一 APP 撤回消息', s2.html().includes('已撤回一条消息'));
s2.click({ 'data-action': 'nav', 'data-page': 'me' });
s2.click({ 'data-action': 'switch-actor', 'data-id': 'me' });
s2.click({ 'data-action': 'nav', 'data-page': 'chat' });
s2.click({ 'data-action': 'open-chat', 'data-id': 'c3' });
i2.value = '';
s2.click({ 'data-action': 'mention', 'data-id': 'ahe' });
check('统一 APP @插入', i2.value === '@阿禾 ');
i2.value = '@共建者-0421 周末见';
s2.click({ 'data-action': 'send', 'data-id': 'c3' });
check('统一 APP @高亮', s2.html().includes('class="mention"'));
s2.click({ 'data-action': 'reply', 'data-id': 'c3-m0' });
check('统一 APP 引用条', s2.html().includes('reply-bar') && s2.html().includes('引用 小满'));
s2.withValues({ 'msg-input': '收到，谢谢提醒' }, () => s2.click({ 'data-action': 'send', 'data-id': 'c3' }));
check('统一 APP 发送引用消息', s2.html().includes('class="quote"') && s2.html().includes('收到，谢谢提醒'));
s2.appEl.listeners.change({ target: { id: 'img-file', files: [{ name: 'a.png', type: 'image/png', size: 1024 }] } });
check('统一 APP 图片消息', s2.html().includes('msg-img') && s2.html().includes('data:image/png;base64,BBBB'));
s2.click({ 'data-action': 'panel', 'data-panel': 'chain' });
s2.withValues({ 'chain-title': '周末一起核对价目表', 'chain-first': '我带本子' }, () => s2.click({ 'data-action': 'submit-chain', 'data-id': 'c3' }));
check('统一 APP 群接龙', s2.html().includes('群接龙') && s2.html().includes('1. 共建者-0421') && s2.html().includes('我带本子'));
s2.click({ 'data-action': 'panel', 'data-panel': 'poll' });
s2.withValues({ 'poll-question': '周末几点？', 'poll-options': '上午 / 下午' }, () => s2.click({ 'data-action': 'submit-poll', 'data-id': 'c3' }));
st2 = JSON.parse(s2.store.cg_app_state);
c2 = st2.chat.chats.find((c) => c.id === 'c3');
const pid = c2.messages.filter((m) => m.type === 'poll').pop().id;
s2.click({ 'data-action': 'vote-poll', 'data-id': pid, 'data-opt': 'o1' });
check('统一 APP 群投票', s2.html().includes('上午 ✓') && s2.html().includes('1 票'));
s2.click({ 'data-action': 'panel', 'data-panel': 'notice' });
s2.withValues({ 'notice-input': '新公告：周末核对价目表，不发广告。' }, () => s2.click({ 'data-action': 'submit-notice', 'data-id': 'c3' }));
check('统一 APP 编辑群公告', s2.html().includes('新公告：周末核对价目表'));
const remote2 = JSON.parse(s2.store.cg_app_state);
remote2.chat.chats.find((c) => c.id === 'c3').messages.push({ id: 'c3-r2', from: 'linjian', text: '另一标签页同步来的消息', type: 'text', at: Date.now(), readBy: ['linjian'] });
s2.store.cg_app_state = JSON.stringify(remote2);
s2.bcInstances[0].onmessage({ data: { t: 'state' } });
check('统一 APP 另一标签页实时刷新', s2.html().includes('另一标签页同步来的消息') && s2.bcInstances[0].sent.length > 0);

/* ---------------- 阶段 0：本机可靠性 ---------------- */
console.log('\n阶段 0 本机可靠性');
const s3 = createStub();
s3.load([
  'apps/commongain/app.config.js',
  'apps/commongain/app-kit.js',
  'apps/commongain/common-gain.js',
  'apps/commongain/seed.js',
  'apps/commongain/media-store.js',
  'apps/commongain/app.js'
]);
check('媒体存储：无 IndexedDB 时安全降级（available=false）', !!(s3.ctx.CGMediaStore) && s3.ctx.CGMediaStore.available() === false);
const swSrc = fs.readFileSync(path.resolve(ROOT, 'apps/commongain/sw.js'), 'utf8');
check('Service Worker：缓存外壳且不拦截接口请求', swSrc.includes('cg-shell-') && swSrc.includes("'/v1/'") && swSrc.includes('index.html'));
check('离线诚实文案：顶栏标注“原型 · 离线演示”', s3.html().includes('原型 · 离线演示'));

s3.click({ 'data-action': 'nav', 'data-page': 'council' });
s3.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
s3.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'for' });
let st3 = JSON.parse(s3.store.cg_app_state);
check('按身份记票：甲身份的表决记在 me 名下', !!(st3.council.myVotes && st3.council.myVotes.me && st3.council.myVotes.me.p1 === 'for') && s3.html().includes('赞成 ✓'));
s3.click({ 'data-action': 'nav', 'data-page': 'me' });
s3.click({ 'data-action': 'switch-actor', 'data-id': 'ahe' });
s3.click({ 'data-action': 'nav', 'data-page': 'council' });
s3.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
check('切换身份后不继承上一身份的已投票标记', !s3.html().includes('赞成 ✓') && !s3.html().includes('反对 ✓'));
check('顶栏对非默认演示身份标注“（演示身份）”', s3.html().includes('（演示身份）'));
s3.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'against' });
st3 = JSON.parse(s3.store.cg_app_state);
check('不同身份各自记票，互不覆盖', st3.council.myVotes.ahe.p1 === 'against' && st3.council.myVotes.me.p1 === 'for' && s3.html().includes('反对 ✓'));
s3.click({ 'data-action': 'nav', 'data-page': 'me' });
s3.click({ 'data-action': 'switch-actor', 'data-id': 'me' });
s3.click({ 'data-action': 'nav', 'data-page': 'council' });
s3.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
check('切回甲身份仍显示自己原来的一票', s3.html().includes('赞成 ✓') && !s3.html().includes('反对 ✓'));

s3.failQuota(true);
s3.click({ 'data-action': 'nav', 'data-page': 'publish' });
s3.withValues({ 'f-shop': 's1', 'f-exp-text': '配额测试：早上七点去买菜，价格和菜场一样新鲜。' }, () => s3.click({ 'data-action': 'submit-exp' }));
check('本机存储写满时给出明确提示而不静默失败', s3.toastHistory.some((x) => x.includes('存储空间不足')));
s3.failQuota(false);

s3.click({ 'data-action': 'nav', 'data-page': 'me' });
let exported = null;
const origPrompt = s3.ctx.prompt;
s3.ctx.prompt = (msg, def) => { exported = def; return null; };
s3.click({ 'data-action': 'export-backup' });
s3.ctx.prompt = origPrompt;
let parsed = null;
try { parsed = JSON.parse(exported); } catch (e) { parsed = null; }
check('导出备份：包含应用标识、版本与完整本机数据', !!(parsed && parsed.app === 'commongain' && parsed.schema === 1 && parsed.state && parsed.state.council.myVotes.ahe.p1 === 'against'));
const dirty = JSON.parse(s3.store.cg_app_state);
dirty.life.experiences.unshift({ id: 'dirty-1', shopId: 's1', author: '测试者', text: '脏数据标记不应出现在恢复后的状态里', tags: [], verified: false, baseUseful: 0, ts: Date.now() });
s3.store.cg_app_state = JSON.stringify(dirty);
s3.appEl.listeners.change({ target: { id: 'backup-file', files: [{ size: exported.length, _text: exported }] } });
const afterImport = JSON.parse(s3.store.cg_app_state);
check('导入备份：恢复本机数据并提示成功', afterImport.council.myVotes.ahe.p1 === 'against' && !afterImport.life.experiences.some((x) => x.id === 'dirty-1') && s3.toastEl.textContent.includes('备份已导入'));
s3.appEl.listeners.change({ target: { id: 'backup-file', files: [{ size: 38, _text: '{"app":"commongain","state":{}}' }] } });
check('导入备份：结构不完整的文件被拒绝', JSON.parse(s3.store.cg_app_state).council.myVotes.ahe.p1 === 'against' && s3.toastEl.textContent.includes('无法导入'));
const legacy = { app: 'commongain', schema: 1, state: JSON.parse(s3.store.cg_app_state) };
legacy.state.council.myVotes = { p1: 'abstain' };
s3.appEl.listeners.change({ target: { id: 'backup-file', files: [{ size: 10, _text: JSON.stringify(legacy) }] } });
const migrated = JSON.parse(s3.store.cg_app_state);
check('旧版平铺表决记录导入时迁移到当前身份名下', !!(migrated.council.myVotes.me && migrated.council.myVotes.me.p1 === 'abstain') && !Object.prototype.hasOwnProperty.call(migrated.council.myVotes, 'p1'));

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
if (failed > 0) process.exit(1);
