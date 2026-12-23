/* 共盈沟通 · 内存存储（仅用于协议联调、本地演示与测试；重启即清空）
 * 生产 / 持久化实现见 sqlite-store.js（同一套 Store 接口，磁盘持久化）。
 */
'use strict';

var crypto = require('crypto');
var RECALL_MS = 120000;

function newId(prefix, bytes) {
  return prefix + '-' + crypto.randomBytes(bytes || 6).toString('hex');
}

function publicUser(u) {
  if (!u) return null;
  return { userId: u.userId, name: u.name, phoneMasked: u.phoneMasked || null };
}

function MemoryStore() {
  this.kind = 'memory';
  this.users = new Map();      /* userId -> { userId, deviceId, phone, phoneMasked, name, createdAt } */
  this.tokens = new Map();     /* token -> userId */
  this.friends = new Map();    /* userId -> Set(friendId) */
  this.messages = [];          /* [{ seq, chatId, from, ... }] */
  this.chats = new Map();      /* chatId -> { chatId, type, name, peerId, members:Set, notice, createdAt, updatedAt } */
  this.read = new Map();       /* userId:chatId -> seq */
  this.sms = new Map();        /* phone -> { codeHash, expiresAt, sentAt, attempts } */
  this.seq = 0;
  this.listeners = new Set();  /* fn(event) */
  this.docs = new Map();       /* kind -> Map(id -> JSON string)：安全 / 交易域文档（见 domain.js） */
}

/* ---------- 通用文档表（拉黑 / 举报 / 商家 / 商品 / 订单 / 支付单 / 审计） ---------- */

MemoryStore.prototype._docGet = function (kind, id) {
  var m = this.docs.get(kind);
  var raw = m && m.get(id);
  return raw ? JSON.parse(raw) : null;
};

MemoryStore.prototype._docPut = function (kind, id, obj) {
  if (!this.docs.has(kind)) this.docs.set(kind, new Map());
  this.docs.get(kind).set(id, JSON.stringify(obj));
  return obj;
};

MemoryStore.prototype._docDelete = function (kind, id) {
  var m = this.docs.get(kind);
  if (m) m.delete(id);
};

MemoryStore.prototype._docAll = function (kind) {
  var m = this.docs.get(kind);
  var out = [];
  if (m) m.forEach(function (raw) { out.push(JSON.parse(raw)); });
  return out;
};

MemoryStore.prototype.emit = function (event) {
  this.listeners.forEach(function (fn) { try { fn(event); } catch (e) { /* 忽略单个订阅者错误 */ } });
};

/* ---------- 账号 ---------- */

MemoryStore.prototype.issueToken = function (userId) {
  var token = crypto.randomBytes(24).toString('hex');
  this.tokens.set(token, userId);
  return token;
};

MemoryStore.prototype.authDevice = function (deviceId, name) {
  var d = String(deviceId || '').trim().slice(0, 64) || ('dev-' + crypto.randomBytes(6).toString('hex'));
  var existing = null;
  this.users.forEach(function (u) { if (u.deviceId === d) existing = u; });
  if (!existing) {
    existing = {
      userId: newId('u', 4),
      deviceId: d,
      phone: null,
      phoneMasked: null,
      name: String(name || '共建者').slice(0, 24),
      createdAt: Date.now()
    };
    this.users.set(existing.userId, existing);
  }
  return { token: this.issueToken(existing.userId), user: publicUser(existing) };
};

MemoryStore.prototype.authPhone = function (phone, name) {
  var existing = null;
  this.users.forEach(function (u) { if (u.phone === phone) existing = u; });
  if (!existing) {
    existing = {
      userId: newId('u', 4),
      deviceId: null,
      phone: phone,
      phoneMasked: phone.slice(0, 3) + '****' + phone.slice(-4),
      name: String(name || ('共建者' + phone.slice(-4))).slice(0, 24),
      createdAt: Date.now()
    };
    this.users.set(existing.userId, existing);
  } else if (name) {
    existing.name = String(name).slice(0, 24);
  }
  return { token: this.issueToken(existing.userId), user: publicUser(existing) };
};

MemoryStore.prototype.userByToken = function (token) {
  var id = this.tokens.get(token);
  return id ? this.users.get(id) : null;
};

MemoryStore.prototype.getUser = function (userId) {
  return this.users.get(userId) || null;
};

MemoryStore.prototype.updateName = function (userId, name) {
  var u = this.users.get(userId);
  if (!u) return null;
  u.name = String(name).slice(0, 24);
  return publicUser(u);
};

/* ---------- 短信验证码 ---------- */

MemoryStore.prototype.saveSmsCode = function (phone, codeHash, expiresAt, sentAt) {
  this.sms.set(phone, { codeHash: codeHash, expiresAt: expiresAt, sentAt: sentAt, attempts: 0 });
};

MemoryStore.prototype.getSmsCode = function (phone) {
  return this.sms.get(phone) || null;
};

MemoryStore.prototype.bumpSmsAttempt = function (phone) {
  var rec = this.sms.get(phone);
  if (rec) rec.attempts += 1;
};

MemoryStore.prototype.clearSmsCode = function (phone) {
  this.sms.delete(phone);
};

/* ---------- 好友 ---------- */

MemoryStore.prototype.addFriend = function (userId, friendId) {
  if (!this.users.has(friendId)) return { error: 'user not found' };
  if (userId === friendId) return { error: 'cannot add self' };
  if (!this.friends.has(userId)) this.friends.set(userId, new Set());
  if (!this.friends.has(friendId)) this.friends.set(friendId, new Set());
  this.friends.get(userId).add(friendId);
  this.friends.get(friendId).add(userId);
  return { ok: true, friend: publicUser(this.users.get(friendId)) };
};

MemoryStore.prototype.areFriends = function (a, b) {
  return !!(this.friends.get(a) && this.friends.get(a).has(b));
};

MemoryStore.prototype.listFriends = function (userId) {
  var self = this;
  var ids = this.friends.get(userId) ? Array.from(this.friends.get(userId)) : [];
  return ids.map(function (id) { return publicUser(self.users.get(id)); }).filter(Boolean);
};

MemoryStore.prototype.searchUsers = function (q, excludeId) {
  var needle = String(q || '').trim().toLowerCase().slice(0, 24);
  var out = [];
  this.users.forEach(function (u) {
    if (u.userId === excludeId) return;
    if (!needle || u.userId.toLowerCase().indexOf(needle) >= 0 || u.name.toLowerCase().indexOf(needle) >= 0) {
      out.push(publicUser(u));
    }
  });
  return out.slice(0, 20);
};

/* ---------- 会话 ---------- */

MemoryStore.prototype.ensureChat = function (chatId, members, notice) {
  if (!this.chats.has(chatId)) {
    var now = Date.now();
    this.chats.set(chatId, {
      chatId: chatId, type: 'group', name: null, peerId: null,
      members: new Set(members || []), notice: notice || '', createdAt: now, updatedAt: now
    });
  }
  return this.chats.get(chatId);
};

MemoryStore.prototype.createChat = function (value) {
  var now = Date.now();
  var chat = {
    chatId: value.chatId || newId('c', 5),
    type: value.type === 'direct' ? 'direct' : 'group',
    name: value.name ? String(value.name).slice(0, 40) : null,
    peerId: value.peerId || null,
    members: new Set(value.memberIds || []),
    notice: value.notice || '',
    createdAt: now,
    updatedAt: now
  };
  this.chats.set(chat.chatId, chat);
  return chat;
};

MemoryStore.prototype.findDirectChat = function (userA, userB) {
  var found = null;
  this.chats.forEach(function (c) {
    if (found || c.type !== 'direct' || !c.peerId) return;
    if (c.members.size === 2 && c.members.has(userA) && c.members.has(userB)) found = c;
  });
  return found;
};

MemoryStore.prototype.getChat = function (chatId) {
  return this.chats.get(chatId) || null;
};

MemoryStore.prototype.isMember = function (chatId, userId) {
  var c = this.chats.get(chatId);
  if (!c) return true;           /* 兼容演示会话：未登记的 chatId 视为公开联调会话 */
  if (c.members.size === 0) return true;
  return c.members.has(userId);
};

MemoryStore.prototype.chatMembers = function (chatId) {
  var c = this.chats.get(chatId);
  return c ? Array.from(c.members) : [];
};

MemoryStore.prototype.setNotice = function (chatId, notice) {
  var c = this.chats.get(chatId);
  if (!c) return null;
  c.notice = String(notice || '').slice(0, 200);
  c.updatedAt = Date.now();
  return c;
};

MemoryStore.prototype.lastSeqOf = function (chatId) {
  for (var i = this.messages.length - 1; i >= 0; i--) if (this.messages[i].chatId === chatId) return this.messages[i].seq;
  return 0;
};

MemoryStore.prototype.getRead = function (userId, chatId) {
  return this.read.get(userId + ':' + chatId) || 0;
};

MemoryStore.prototype.listChats = function (userId) {
  var self = this;
  var out = [];
  this.chats.forEach(function (c) {
    if (c.members.size > 0 && !c.members.has(userId)) return;
    var reads = {};
    c.members.forEach(function (m) { reads[m] = self.getRead(m, c.chatId); });
    out.push({
      chatId: c.chatId, type: c.type, name: c.name, peerId: c.peerId, notice: c.notice,
      members: Array.from(c.members), reads: reads, lastSeq: self.lastSeqOf(c.chatId),
      createdAt: c.createdAt, updatedAt: c.updatedAt
    });
  });
  return out;
};

/* ---------- 消息 ---------- */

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
    items: value.type === 'chain' ? [{ userId: user.userId, name: user.name, note: value.note || '' }] : null,
    replyTo: value.replyTo || null,
    clientMsgId: value.clientMsgId,
    recalled: false,
    at: Date.now()
  };
  this.messages.push(msg);
  this.ensureChat(value.chatId, []).updatedAt = msg.at;
  this.emit({ event: 'message', seq: msg.seq, chatId: msg.chatId, message: msg });
  return { duplicate: false, message: msg };
};

MemoryStore.prototype.getMessage = function (userKey, clientMsgId) {
  for (var i = this.messages.length - 1; i >= 0; i--) {
    var m = this.messages[i];
    if (m.from === userKey && m.clientMsgId === clientMsgId) return m;
  }
  return null;
};

MemoryStore.prototype.findMessageInChat = function (chatId, clientMsgId) {
  for (var i = this.messages.length - 1; i >= 0; i--) {
    var m = this.messages[i];
    if (m.chatId === chatId && m.clientMsgId === clientMsgId) return m;
  }
  return null;
};

MemoryStore.prototype.updateMessage = function (user, input) {
  var m = this.findMessageInChat(input.chatId, input.clientMsgId);
  if (!m) return { error: 'message not found' };
  if (m.recalled) return { error: 'message recalled' };

  if (input.action === 'chain-join' && m.type === 'chain') {
    m.items = m.items || [];
    for (var i = 0; i < m.items.length; i++) {
      if (m.items[i].userId === user.userId) return { error: 'already joined' };
    }
    m.items.push({ userId: user.userId, name: user.name, note: '' });
  } else if (input.action === 'poll-vote' && m.type === 'poll') {
    var target = null;
    (m.options || []).forEach(function (o) {
      if (o.id === input.optId) target = o;
      var idx = o.votes.indexOf(user.userId);
      if (idx >= 0 && o.id !== input.optId) o.votes.splice(idx, 1);
    });
    if (!target) return { error: 'option not found' };
    if (target.votes.indexOf(user.userId) >= 0) return { error: 'already voted' };
    target.votes.push(user.userId);
  } else {
    return { error: 'unsupported action' };
  }
  var c = this.chats.get(m.chatId);
  if (c) c.updatedAt = Date.now();
  this.emit({ event: 'message_update', seq: this.seq, chatId: m.chatId, message: m });
  return { ok: true, message: m };
};

MemoryStore.prototype.recallMessage = function (user, input) {
  var m = this.getMessage(user.userId, input.clientMsgId);
  if (!m) return { error: 'message not found' };
  if (m.chatId !== input.chatId) return { error: 'chat mismatch' };
  if (m.recalled) return { ok: true, message: m };
  if (Date.now() - m.at > RECALL_MS) return { error: 'recall window expired' };
  m.recalled = true;
  m.text = '';
  m.image = null;
  m.replyTo = null;
  var c = this.chats.get(m.chatId);
  if (c) c.updatedAt = Date.now();
  this.emit({ event: 'message_recalled', seq: this.seq, chatId: m.chatId, message: m });
  return { ok: true, message: m };
};

MemoryStore.prototype.syncSince = function (userId, chatId, sinceSeq) {
  var since = Number(sinceSeq) || 0;
  var out = [];
  for (var i = 0; i < this.messages.length; i++) {
    var m = this.messages[i];
    if (m.seq <= since) continue;
    if (chatId && m.chatId !== chatId) continue;
    if (!this.isMember(m.chatId, userId)) continue;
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

/* 审核后台强制下架消息（不受 2 分钟撤回窗口限制） */
MemoryStore.prototype.adminRemoveMessage = function (chatId, clientMsgId) {
  var m = this.findMessageInChat(chatId, clientMsgId);
  if (!m) return null;
  m.recalled = true;
  m.text = '';
  m.image = null;
  m.replyTo = null;
  var c = this.chats.get(m.chatId);
  if (c) c.updatedAt = Date.now();
  this.emit({ event: 'message_recalled', seq: this.seq, chatId: m.chatId, message: m });
  return m;
};

MemoryStore.prototype.subscribe = function (fn) {
  var self = this;
  this.listeners.add(fn);
  return function () { self.listeners.delete(fn); };
};

MemoryStore.prototype.close = function () { /* 内存存储无需关闭 */ };

require('./domain').install(MemoryStore.prototype);

module.exports = {
  MemoryStore: MemoryStore,
  publicUser: publicUser,
  newId: newId,
  RECALL_MS: RECALL_MS
};