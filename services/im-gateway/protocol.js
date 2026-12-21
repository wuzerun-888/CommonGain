/* 共盈沟通 · 协议定义（v1，零依赖）
 * 目标：给 P0 前端模拟与 P1 服务端一份同一口径的消息模型与校验函数。
 * 注意：本文件只做结构与长度校验，不包含任何业务分配逻辑。
 */
'use strict';

var PROTOCOL_VERSION = 1;
var MESSAGE_TYPES = ['text', 'image', 'chain', 'poll'];
var MAX_TEXT_LEN = 2000;
var MAX_IMAGE_BYTES = 1536 * 1024;
var MAX_CLIENT_ID_LEN = 64;
var MAX_CHAT_ID_LEN = 64;

function isNonEmptyString(v, max) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

function validateSend(input) {
  if (!input || typeof input !== 'object') return { ok: false, error: 'body must be an object' };
  var chatId = input.chatId;
  if (!isNonEmptyString(chatId, MAX_CHAT_ID_LEN)) return { ok: false, error: 'chatId required' };
  var clientMsgId = input.clientMsgId;
  if (!isNonEmptyString(clientMsgId, MAX_CLIENT_ID_LEN)) return { ok: false, error: 'clientMsgId required' };
  var type = input.type || 'text';
  if (MESSAGE_TYPES.indexOf(type) < 0) return { ok: false, error: 'unsupported type' };

  var out = {
    chatId: chatId,
    clientMsgId: clientMsgId,
    type: type,
    replyTo: typeof input.replyTo === 'string' ? input.replyTo.slice(0, MAX_CLIENT_ID_LEN) : null
  };

  if (type === 'text') {
    if (!isNonEmptyString(input.text, MAX_TEXT_LEN)) return { ok: false, error: 'text required (1-' + MAX_TEXT_LEN + ' chars)' };
    out.text = input.text;
  } else if (type === 'image') {
    if (typeof input.image !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(input.image)) {
      return { ok: false, error: 'image must be a data URL (png/jpeg/webp/gif)' };
    }
    if (input.image.length > MAX_IMAGE_BYTES) return { ok: false, error: 'image too large' };
    out.image = input.image;
  } else if (type === 'chain') {
    if (!isNonEmptyString(input.title, 80)) return { ok: false, error: 'chain title required' };
    out.title = input.title;
    out.note = typeof input.note === 'string' ? input.note.slice(0, 80) : '';
  } else if (type === 'poll') {
    if (!isNonEmptyString(input.question, 120)) return { ok: false, error: 'poll question required' };
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 6) {
      return { ok: false, error: 'poll needs 2-6 options' };
    }
    out.question = input.question;
    out.options = input.options.map(function (t, i) {
      if (!isNonEmptyString(t, 40)) return null;
      return { id: 'o' + (i + 1), text: t, votes: [] };
    });
    if (out.options.some(function (o) { return o === null; })) return { ok: false, error: 'invalid poll option' };
  }
  return { ok: true, value: out };
}

function validateToken(token) {
  return typeof token === 'string' && token.length >= 16 && token.length <= 128;
}

module.exports = {
  PROTOCOL_VERSION: PROTOCOL_VERSION,
  MESSAGE_TYPES: MESSAGE_TYPES,
  MAX_TEXT_LEN: MAX_TEXT_LEN,
  MAX_IMAGE_BYTES: MAX_IMAGE_BYTES,
  validateSend: validateSend,
  validateToken: validateToken
};
