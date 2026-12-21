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
  const localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const appEl = { innerHTML: '', listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } };
  const toastEl = { classList: { add() {}, remove() {} }, setAttribute() {}, textContent: '' };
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
  const ctx = { console, Date, Math, JSON, setTimeout, clearTimeout, localStorage, document, confirm: () => true, scrollTo() {}, prompt: () => '测试者' };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  return {
    ctx, appEl, store,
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
check('模块卡标题使用短名', !home.includes('共盈生活') && !home.includes('共盈沟通') && !home.includes('共盈议事') && home.includes('电商生态'));
check('首页无 undefined/NaN', !home.includes('undefined') && !home.includes('NaN'));
check('首页含成员资格与合规脚注', home.includes('等额成员资格') && home.includes('CG-000421') && home.includes('预演（税前）'));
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

/* 议事模块 */
s.click({ 'data-action': 'nav', 'data-page': 'council' });
check('提案列表渲染', s.html().includes('在共盈生活里增加「体验纠错」公开记录') && s.html().includes('表决中') && s.html().includes('发起提案'));
s.click({ 'data-action': 'open-proposal', 'data-id': 'p1' });
check('提案详情渲染', s.html().includes('要解决的问题') && s.html().includes('9 / 至少 5'));
s.click({ 'data-action': 'vote', 'data-id': 'p1', 'data-vote': 'for' });
check('表决生效并可改票', s.html().includes('10 / 至少 5') && s.html().includes('赞成 ✓'));
s.withValues({ 'comment-input': '支持方案 A，纠错理由要具体。' }, () => s.click({ 'data-action': 'comment-proposal', 'data-id': 'p1' }));
check('提案评论生效', s.html().includes('支持方案 A，纠错理由要具体。'));
s.click({ 'data-action': 'close-proposal', 'data-id': 'p1' });
check('模拟截止计票', s.html().includes('已通过') && s.html().includes('试运行结论仅'));
s.click({ 'data-action': 'nav', 'data-page': 'proposal-new' });
s.withValues({ 'f-title': '测试提案', 'f-cat': 'product', 'f-problem': '问题', 'f-solution': '方案', 'f-risk': '风险', 'f-review': '复盘' }, () => {
  s.click({ 'data-action': 'submit-proposal' });
});
check('发起提案生效', s.html().includes('测试提案') && s.html().includes('讨论中'));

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

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
if (failed > 0) process.exit(1);
