/* 共盈沟通 · 内存存储骨架（仅用于协议联调与本地演示，重启即清空）
 * 生产实现应替换为持久化存储（Postgres/SQLite + 对象存储），并在此层接入实名、审核、留存合规。
 */
'use strict';

var crypto = require('crypto');

function MemoryStore() {
  this.users = new Map();      /* userId -> { userId, deviceId, name, createdAt } */
  this.tokens = new Map();     /* token -> userId */
  this.messages = [];          /* [{ seq, chatId, from, type, text, image, replyTo, at, clientMsgId }] */
  this.chats = new Map();      /* chatId -> { chatId, members: Set, notice } */
  this.read = new Map();       /* userId:chatId -> seq */
  this.seq = 0;
  this.listeners = new Set();  /* fn(event) */
}

MemoryStore.prototype.authDevice = function (deviceId, name) {
  var d = String(deviceId || '').trim().slice(0, 64) || ('dev-' + crypto.randomBytes(6).toString('hex'));
  var existing = null;
  var self = this;
  this.users.forEach(function (u) { if (u.deviceId === d) existing = u; });
  if (!existing) {
    existing = {
      userId: 'u-' + crypto.randomBytes(4).toString('hex'),
      deviceId: d,
      name: String(name || '共建者').slice(0, 24),
      createdAt: Date.now()
    };
    this.users.set(existing.userId, existing);
  }
  var token = crypto.randomBytes(24).toString('hex');
  this.tokens.set(token, existing.userId);
  return { token: token, user: { userId: existing.userId, name: existing.name } };
};

MemoryStore.prototype.userByToken = function (token) {
  var id = this.tokens.get(token);
  return id ? this.users.get(id) : null;
};

MemoryStore.prototype.ensureChat = function (chatId, members, notice) {
  if (!this.chats.has(chatId)) {
    this.chats.set(chatId, { chatId: chatId, members: new Set(members || []), notice: notice || '' });
  }
  return this.chats.get(chatId);
};

MemoryStore.prototype.listChats = function (userId) {
  var out = [];
  this.chats.forEach(function (c) {
    if (c.members.size === 0 || c.members.has(userId)) {
      out.push({ chatId: c.chatId, notice: c.notice, members: Array.from(c.members) });
    }
  });
  return out;
};

MemoryStore.prototype.appendMessage = function (user, value) {
  /* 幂等：同一用户的同一 clientMsgId 只落一条 */
  for (var i = this.messages.length - 1; i >= 0; i--) {
    var m = this.messages[i];
    if (m.from === user.userId && m.clientMsgId === value.clientMsgId) return { duplicate: true, message: m };
  }
  this.seq += 1;
  var msg = {
    seq: this.seq,
    chatId: value.chatId,
    from: user.userId,
    fromName: user.name,
    type: value.type,
    text: value.text || '',
    image: value.image || null,
    title: value.title || null,
    note: value.note || null,
    question: value.question || null,
    options: value.options || null,
    replyTo: value.replyTo || null,
    clientMsgId: value.clientMsgId,
    at: Date.now()
  };
  this.messages.push(msg);
  this.ensureChat(value.chatId, []);
  var event = { event: 'message', seq: msg.seq, chatId: msg.chatId, message: msg };
  this.listeners.forEach(function (fn) { try { fn(event); } catch (e) { /* 忽略单个订阅者错误 */ } });
  return { duplicate: false, message: msg };
};

MemoryStore.prototype.syncSince = function (userId, chatId, sinceSeq) {
  var since = Number(sinceSeq) || 0;
  var out = [];
  for (var i = 0; i < this.messages.length; i++) {
    var m = this.messages[i];
    if (m.seq <= since) continue;
    if (chatId && m.chatId !== chatId) continue;
    var chat = this.chats.get(m.chatId);
    if (chat && chat.members.size > 0 && !chat.members.has(userId)) continue;
    out.push(m);
  }
  return { seq: this.seq, messages: out, serverTime: Date.now() };
};

MemoryStore.prototype.markRead = function (userId, chatId, upToSeq) {
  var key = userId + ':' + chatId;
  var prev = this.read.get(key) || 0;
  var next = Math.max(prev, Number(upToSeq) || 0);
  this.read.set(key, next);
  return { chatId: chatId, readSeq: next };
};

MemoryStore.prototype.subscribe = function (fn) {
  var self = this;
  this.listeners.add(fn);
  return function () { self.listeners.delete(fn); };
};

module.exports = { MemoryStore: MemoryStore };
