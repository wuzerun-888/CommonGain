/* 共盈 · 内容安全：敏感词过滤（服务端统一口径，零依赖）
 * 说明：这是一层"最小可用"的关键词拦截，只拦明显违规的引流/诈骗/辱骂，不替代人工审核。
 * 词库可用环境变量 CG_SENSITIVE_WORDS 追加（英文逗号分隔），也可通过 CG_SENSITIVE_WORDS_ONLY=1 只用自定义词库。
 */
'use strict';

var DEFAULT_WORDS = [
  '加微信', '加我微信', '加V信', '刷单', '兼职日结', '代开发票', '办证', '博彩', '网络赌博', '色情', '裸聊',
  '刷粉', '贷款秒批', '洗钱', '套现', '传销', '高利贷', '枪支', '毒品', '迷药', '诈骗',
  '傻逼', '操你', '去死', '滚蛋'
];

function words() {
  var extra = String(process.env.CG_SENSITIVE_WORDS || '').split(',').map(function (w) { return w.trim(); }).filter(Boolean);
  if (process.env.CG_SENSITIVE_WORDS_ONLY === '1') return extra;
  return DEFAULT_WORDS.concat(extra);
}

/* 检查若干段文本，命中返回命中的词，否则返回 null */
function findHit(texts) {
  var list = words();
  var all = (Array.isArray(texts) ? texts : [texts]).filter(function (t) { return typeof t === 'string' && t; }).join('\n').toLowerCase();
  if (!all) return null;
  for (var i = 0; i < list.length; i++) {
    if (list[i] && all.indexOf(String(list[i]).toLowerCase()) >= 0) return list[i];
  }
  return null;
}

function checkText(texts) {
  var hit = findHit(texts);
  return hit ? { ok: false, hit: hit, error: '内容包含敏感词「' + hit + '」，请修改后再提交' } : { ok: true };
}

module.exports = { words: words, findHit: findHit, checkText: checkText, DEFAULT_WORDS: DEFAULT_WORDS };