/* 共盈沟通 · SQLite 持久化存储（Node.js ≥ 22.5 内置 node:sqlite，零第三方依赖）
 * 与 store.js 的 MemoryStore 实现同一套 Store 接口，重启不丢数据。
 * 位置：默认 services/im-gateway/data/gateway.db（可用 CG_DB_PATH 指定；:memory: 用于测试）。
 */
'use strict';

var crypto = require('crypto');
var fs = require('fs');
var path = require('path');
var base = require('./store');

var newId = base.newId;
var publicUser = base.publicUser;
var RECALL_MS = base.RECALL_MS;

function loadSqlite() {
  try { return require('node:sqlite'); } catch (e) { return null; }
}

function sqliteAvailable() {
  return !!loadSqlite();
}

var SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (',
  '  user_id TEXT PRIMARY KEY,',
  '  device_id TEXT UNIQUE,',
  '  phone TEXT UNIQUE,',
  '  phone_masked TEXT,',
  '  name TEXT NOT NULL,',
  '  created_at INTEGER NOT NULL',
  ');',
  'CREATE TABLE IF NOT EXISTS tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL);',
  'CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id);',
  'CREATE TABLE IF NOT EXISTS sms_codes (phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, sent_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);',
  'CREATE TABLE IF NOT EXISTS friends (user_id TEXT NOT NULL, friend_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, friend_id));',
  'CREATE TABLE IF NOT EXISTS chats (chat_id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT, peer_id TEXT, notice TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);',
  'CREATE TABLE IF NOT EXISTS chat_members (chat_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (chat_id, user_id));',
  'CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id);',
  'CREATE TABLE IF NOT EXISTS messages (',
  '  seq INTEGER PRIMARY KEY AUTOINCREMENT,',
  '  chat_id TEXT NOT NULL,',
  '  from_user TEXT NOT NULL,',
  '  from_name TEXT NOT NULL,',
  '  client_msg_id TEXT NOT NULL,',
  '  type TEXT NOT NULL,',
  '  payload TEXT NOT NULL DEFAULT \'{}\',',
  '  reply_to TEXT,',
  '  recalled INTEGER NOT NULL DEFAULT 0,',
  '  at INTEGER NOT NULL,',
  '  UNIQUE (from_user, client_msg_id)',
  ');',
  'CREATE INDEX IF NOT EXISTS idx_messages_chat_seq ON messages(chat_id, seq);',
  'CREATE TABLE IF NOT EXISTS reads (user_id TEXT NOT NULL, chat_id TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, chat_id));',
  'CREATE TABLE IF NOT EXISTS docs (kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (kind, id));'
].join('\n');

function SqliteStore(dbPath) {
  var sqlite = loadSqlite();
  if (!sqlite) throw new Error('node:sqlite 不可用：需要 Node.js 22.5 及以上');
  dbPath = dbPath || ':memory:';
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  this.kind = 'sqlite';
  this.dbPath = dbPath;
  this.db = new sqlite.DatabaseSync(dbPath);
  this.db.exec('PRAGMA journal_mode = WAL;');
  this.db.exec('PRAGMA busy_timeout = 3000;');
  this.db.exec(SCHEMA);
  this.listeners = new Set();
  this.seq = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM messages').get().m;
}

SqliteStore.prototype.emit = function (event) {
  this.listeners.forEach(function (fn) { try { fn(event); } catch (e) { /* 忽略单个订阅者错误 */ } });
};

SqliteStore.prototype._userRow = function (row) {
  if (!row) return null;
  return {
    userId: row.user_id, deviceId: row.device_id, phone: row.phone,
    phoneMasked: row.phone_masked, name: row.name, createdAt: row.created_at
  };
};

SqliteStore.prototype._messageRow = function (row) {
  if (!row) return null;
  var data = {};
  try { data = JSON.parse(row.payload || '{}'); } catch (e) { data = {}; }
  return {
    seq: row.seq,
    chatId: row.chat_id,
    from: row.from_user,
    fromName: row.from_name,
    type: row.type,
    text: data.text || '',
    image: data.image || null,
    title: data.title || null,
    note: data.note || null,
    question: data.question || null,
    options: data.options || null,
    items: data.items || null,
    replyTo: row.reply_to || null,
    clientMsgId: row.client_msg_id,
    recalled: !!row.recalled,
    at: row.at
  };
};

SqliteStore.prototype._chatOf = function (row) {
  if (!row) return null;
  var members = this.db.prepare('SELECT user_id FROM chat_members WHERE chat_id = ?').all(row.chat_id).map(function (m) { return m.user_id; });
  return {
    chatId: row.chat_id, type: row.type, name: row.name, peerId: row.peer_id,
    members: members, notice: row.notice || '', createdAt: row.created_at, updatedAt: row.updated_at
  };
};

/* ---------- 通用文档表（拉黑 / 举报 / 商家 / 商品 / 订单 / 支付单 / 审计，见 domain.js） ---------- */

SqliteStore.prototype._docGet = function (kind, id) {
  var r = this.db.prepare('SELECT body FROM docs WHERE kind = ? AND id = ?').get(kind, id);
  return r ? JSON.parse(r.body) : null;
};

SqliteStore.prototype._docPut = function (kind, id, obj) {
  this.db.prepare('INSERT INTO docs (kind, id, body, updated_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(kind, id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at')
    .run(kind, id, JSON.stringify(obj), Date.now());
  return obj;
};

SqliteStore.prototype._docDelete = function (kind, id) {
  this.db.prepare('DELETE FROM docs WHERE kind = ? AND id = ?').run(kind, id);
};

SqliteStore.prototype._docAll = function (kind) {
  return this.db.prepare('SELECT body FROM docs WHERE kind = ?').all(kind).map(function (r) { return JSON.parse(r.body); });
};

/* ---------- 账号 ---------- */

SqliteStore.prototype.issueToken = function (userId) {
  var token = crypto.randomBytes(24).toString('hex');
  this.db.prepare('INSERT INTO tokens (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, Date.now());
  return token;
};

SqliteStore.prototype._insertUser = function (row) {
  this.db.prepare('INSERT INTO users (user_id, device_id, phone, phone_masked, name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(row.userId, row.deviceId || null, row.phone || null, row.phoneMasked || null, row.name, row.createdAt);
  return row;
};

SqliteStore.prototype.authDevice = function (deviceId, name) {
  var d = String(deviceId || '').trim().slice(0, 64) || ('dev-' + crypto.randomBytes(6).toString('hex'));
  var row = this.db.prepare('SELECT * FROM users WHERE device_id = ?').get(d);
  var user = this._userRow(row);
  if (!user) {
    user = this._insertUser({
      userId: newId('u', 4), deviceId: d, name: String(name || '共建者').slice(0, 24), createdAt: Date.now()
    });
  }
  return { token: this.issueToken(user.userId), user: publicUser(user) };
};

SqliteStore.prototype.authPhone = function (phone, name) {
  var row = this.db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
  var user = this._userRow(row);
  if (!user) {
    user = this._insertUser({
      userId: newId('u', 4), phone: phone,
      phoneMasked: phone.slice(0, 3) + '****' + phone.slice(-4),
      name: String(name || ('共建者' + phone.slice(-4))).slice(0, 24),
      createdAt: Date.now()
    });
  } else if (name) {
    this.db.prepare('UPDATE users SET name = ? WHERE user_id = ?').run(String(name).slice(0, 24), user.userId);
    user.name = String(name).slice(0, 24);
  }
  return { token: this.issueToken(user.userId), user: publicUser(user) };
};

SqliteStore.prototype.userByToken = function (token) {
  var row = this.db.prepare('SELECT u.* FROM tokens t JOIN users u ON u.user_id = t.user_id WHERE t.token = ?').get(token);
  return this._userRow(row);
};

SqliteStore.prototype.getUser = function (userId) {
  return this._userRow(this.db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId));
};

SqliteStore.prototype.updateName = function (userId, name) {
  var next = String(name || '').trim().slice(0, 24);
  if (!next) return null;
  this.db.prepare('UPDATE users SET name = ? WHERE user_id = ?').run(next, userId);
  return publicUser(this.getUser(userId));
};

/* ---------- 短信验证码 ---------- */

SqliteStore.prototype.saveSmsCode = function (phone, codeHash, expiresAt, sentAt) {
  this.db.prepare('INSERT INTO sms_codes (phone, code_hash, expires_at, sent_at, attempts) VALUES (?, ?, ?, ?, 0) ' +
    'ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, sent_at = excluded.sent_at, attempts = 0')
    .run(phone, codeHash, expiresAt, sentAt);
};

SqliteStore.prototype.getSmsCode = function (phone) {
  var r = this.db.prepare('SELECT * FROM sms_codes WHERE phone = ?').get(phone);
  return r ? { codeHash: r.code_hash, expiresAt: r.expires_at, sentAt: r.sent_at, attempts: r.attempts } : null;
};

SqliteStore.prototype.bumpSmsAttempt = function (phone) {
  this.db.prepare('UPDATE sms_codes SET attempts = attempts + 1 WHERE phone = ?').run(phone);
};

SqliteStore.prototype.clearSmsCode = function (phone) {
  this.db.prepare('DELETE FROM sms_codes WHERE phone = ?').run(phone);
};

/* ---------- 好友 ---------- */

SqliteStore.prototype.addFriend = function (userId, friendId) {
  if (!this.getUser(friendId)) return { error: 'user not found' };
  if (userId === friendId) return { error: 'cannot add self' };
  var now = Date.now();
  var st = this.db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)');
  st.run(userId, friendId, now);
  st.run(friendId, userId, now);
  return { ok: true, friend: publicUser(this.getUser(friendId)) };
};

SqliteStore.prototype.areFriends = function (a, b) {
  return !!this.db.prepare('SELECT 1 AS x FROM friends WHERE user_id = ? AND friend_id = ?').get(a, b);
};

SqliteStore.prototype.listFriends = function (userId) {
  return this.db.prepare('SELECT u.* FROM friends f JOIN users u ON u.user_id = f.friend_id WHERE f.user_id = ? ORDER BY f.created_at')
    .all(userId).map(function (r) { return publicUser({ userId: r.user_id, name: r.name, phoneMasked: r.phone_masked }); });
};

SqliteStore.prototype.searchUsers = function (q, excludeId) {
  var needle = String(q || '').trim().slice(0, 24);
  var like = '%' + needle + '%';
  var rows = this.db.prepare('SELECT user_id, name, phone_masked FROM users WHERE user_id != ? AND (user_id LIKE ? OR name LIKE ?) LIMIT 20')
    .all(excludeId || '', like, like);
  return rows.map(function (r) { return publicUser({ userId: r.user_id, name: r.name, phoneMasked: r.phone_masked }); });
};

/* ---------- 会话 ---------- */

SqliteStore.prototype.ensureChat = function (chatId, members, notice) {
  var existing = this.getChat(chatId);
  if (existing) return existing;
  var now = Date.now();
  this.db.prepare('INSERT INTO chats (chat_id, type, name, peer_id, notice, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(chatId, 'group', null, null, notice || '', now, now);
  var st = this.db.prepare('INSERT OR IGNORE INTO chat_members (chat_id, user_id) VALUES (?, ?)');
  (members || []).forEach(function (m) { st.run(chatId, m); });
  return this.getChat(chatId);
};

SqliteStore.prototype.createChat = function (value) {
  var now = Date.now();
  var chat = {
    chatId: value.chatId || newId('c', 5),
    type: value.type === 'direct' ? 'direct' : 'group',
    name: value.name ? String(value.name).slice(0, 40) : null,
    peerId: value.peerId || null,
    notice: value.notice || '',
    members: value.memberIds || [],
    createdAt: now, updatedAt: now
  };
  this.db.prepare('INSERT INTO chats (chat_id, type, name, peer_id, notice, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(chat.chatId, chat.type, chat.name, chat.peerId, chat.notice, now, now);
  var st = this.db.prepare('INSERT OR IGNORE INTO chat_members (chat_id, user_id) VALUES (?, ?)');
  chat.members.forEach(function (m) { st.run(chat.chatId, m); });
  return chat;
};

SqliteStore.prototype.findDirectChat = function (userA, userB) {
  var row = this.db.prepare(
    'SELECT c.* FROM chats c WHERE c.type = \'direct\' ' +
    'AND (SELECT COUNT(*) FROM chat_members m WHERE m.chat_id = c.chat_id) = 2 ' +
    'AND EXISTS (SELECT 1 FROM chat_members m2 WHERE m2.chat_id = c.chat_id AND m2.user_id = ?) ' +
    'AND EXISTS (SELECT 1 FROM chat_members m3 WHERE m3.chat_id = c.chat_id AND m3.user_id = ?) LIMIT 1'
  ).get(userA, userB);
  return row ? this._chatOf(row) : null;
};

SqliteStore.prototype.getChat = function (chatId) {
  return this._chatOf(this.db.prepare('SELECT * FROM chats WHERE chat_id = ?').get(chatId));
};

SqliteStore.prototype.isMember = function (chatId, userId) {
  var c = this.getChat(chatId);
  if (!c) return true;
  if (c.members.length === 0) return true;
  return c.members.indexOf(userId) >= 0;
};

SqliteStore.prototype.chatMembers = function (chatId) {
  var c = this.getChat(chatId);
  return c ? c.members : [];
};

SqliteStore.prototype.setNotice = function (chatId, notice) {
  var c = this.getChat(chatId);
  if (!c) return null;
  var now = Date.now();
  this.db.prepare('UPDATE chats SET notice = ?, updated_at = ? WHERE chat_id = ?').run(String(notice || '').slice(0, 200), now, chatId);
  c.notice = String(notice || '').slice(0, 200);
  c.updatedAt = now;
  return c;
};

SqliteStore.prototype.lastSeqOf = function (chatId) {
  var r = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM messages WHERE chat_id = ?').get(chatId);
  return r ? r.m : 0;
};

SqliteStore.prototype.getRead = function (userId, chatId) {
  var r = this.db.prepare('SELECT seq FROM reads WHERE user_id = ? AND chat_id = ?').get(userId, chatId);
  return r ? r.seq : 0;
};

SqliteStore.prototype.listChats = function (userId) {
  var self = this;
  var rows = this.db.prepare(
    'SELECT c.* FROM chats c WHERE (SELECT COUNT(*) FROM chat_members m WHERE m.chat_id = c.chat_id) = 0 ' +
    'OR EXISTS (SELECT 1 FROM chat_members m2 WHERE m2.chat_id = c.chat_id AND m2.user_id = ?) ORDER BY c.updated_at DESC'
  ).all(userId);
  return rows.map(function (row) {
    var c = self._chatOf(row);
    var reads = {};
    c.members.forEach(function (m) { reads[m] = self.getRead(m, c.chatId); });
    return {
      chatId: c.chatId, type: c.type, name: c.name, peerId: c.peerId, notice: c.notice,
      members: c.members, reads: reads, lastSeq: self.lastSeqOf(c.chatId),
      createdAt: c.createdAt, updatedAt: c.updatedAt
    };
  });
};

/* ---------- 消息 ---------- */

SqliteStore.prototype.appendMessage = function (user, value) {
  var dup = this.db.prepare('SELECT * FROM messages WHERE from_user = ? AND client_msg_id = ?').get(user.userId, value.clientMsgId);
  if (dup) return { duplicate: true, message: this._messageRow(dup) };

  var payload = {
    text: value.text || '',
    image: value.image || null,
    title: value.title || null,
    note: value.note || null,
    question: value.question || null,
    options: value.options || null,
    items: value.type === 'chain' ? [{ userId: user.userId, name: user.name, note: value.note || '' }] : null
  };
  var at = Date.now();
  var info = this.db.prepare(
    'INSERT INTO messages (chat_id, from_user, from_name, client_msg_id, type, payload, reply_to, recalled, at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
  ).run(value.chatId, user.userId, user.name, value.clientMsgId, value.type, JSON.stringify(payload), value.replyTo || null, at);
  var seq = Number(info.lastInsertRowid);
  this.seq = Math.max(this.seq, seq);
  this.ensureChat(value.chatId, []);
  this.db.prepare('UPDATE chats SET updated_at = ? WHERE chat_id = ?').run(at, value.chatId);
  var msg = this._messageRow(this.db.prepare('SELECT * FROM messages WHERE seq = ?').get(seq));
  this.emit({ event: 'message', seq: msg.seq, chatId: msg.chatId, message: msg });
  return { duplicate: false, message: msg };
};

SqliteStore.prototype.getMessage = function (userKey, clientMsgId) {
  return this._messageRow(this.db.prepare('SELECT * FROM messages WHERE from_user = ? AND client_msg_id = ?').get(userKey, clientMsgId));
};

SqliteStore.prototype.findMessageInChat = function (chatId, clientMsgId) {
  return this._messageRow(this.db.prepare('SELECT * FROM messages WHERE chat_id = ? AND client_msg_id = ? ORDER BY seq DESC LIMIT 1').get(chatId, clientMsgId));
};

SqliteStore.prototype._saveMessagePayload = function (msg) {
  var payload = JSON.stringify({
    text: msg.text || '', image: msg.image || null, title: msg.title || null, note: msg.note || null,
    question: msg.question || null, options: msg.options || null, items: msg.items || null
  });
  this.db.prepare('UPDATE messages SET payload = ?, reply_to = ?, recalled = ? WHERE seq = ?')
    .run(payload, msg.replyTo || null, msg.recalled ? 1 : 0, msg.seq);
};

SqliteStore.prototype.updateMessage = function (user, input) {
  var m = this.findMessageInChat(input.chatId, input.clientMsgId);
  if (!m) return { error: 'message not found' };
  if (m.recalled) return { error: 'message recalled' };

  if (input.action === 'chain-join' && m.type === 'chain') {
    m.items = m.items || [];
    for (var i = 0; i < m.items.length; i++) if (m.items[i].userId === user.userId) return { error: 'already joined' };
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
  this._saveMessagePayload(m);
  this.db.prepare('UPDATE chats SET updated_at = ? WHERE chat_id = ?').run(Date.now(), m.chatId);
  this.emit({ event: 'message_update', seq: this.seq, chatId: m.chatId, message: m });
  return { ok: true, message: m };
};

SqliteStore.prototype.recallMessage = function (user, input) {
  var m = this.getMessage(user.userId, input.clientMsgId);
  if (!m) return { error: 'message not found' };
  if (m.chatId !== input.chatId) return { error: 'chat mismatch' };
  if (m.recalled) return { ok: true, message: m };
  if (Date.now() - m.at > RECALL_MS) return { error: 'recall window expired' };
  m.recalled = true;
  m.text = '';
  m.image = null;
  m.replyTo = null;
  this._saveMessagePayload(m);
  this.db.prepare('UPDATE chats SET updated_at = ? WHERE chat_id = ?').run(Date.now(), m.chatId);
  this.emit({ event: 'message_recalled', seq: this.seq, chatId: m.chatId, message: m });
  return { ok: true, message: m };
};

SqliteStore.prototype.syncSince = function (userId, chatId, sinceSeq) {
  var since = Number(sinceSeq) || 0;
  var rows = chatId
    ? this.db.prepare('SELECT * FROM messages WHERE chat_id = ? AND seq > ? ORDER BY seq').all(chatId, since)
    : this.db.prepare('SELECT * FROM messages WHERE seq > ? ORDER BY seq').all(since);
  var self = this;
  var out = [];
  rows.forEach(function (row) {
    if (!self.isMember(row.chat_id, userId)) return;
    out.push(self._messageRow(row));
  });
  return { seq: this.seq, messages: out, serverTime: Date.now() };
};

SqliteStore.prototype.markRead = function (userId, chatId, upToSeq) {
  var prev = this.getRead(userId, chatId);
  var next = Math.max(prev, Number(upToSeq) || 0);
  this.db.prepare('INSERT INTO reads (user_id, chat_id, seq) VALUES (?, ?, ?) ON CONFLICT(user_id, chat_id) DO UPDATE SET seq = excluded.seq')
    .run(userId, chatId, next);
  return { chatId: chatId, readSeq: next };
};

/* 审核后台强制下架消息（不受 2 分钟撤回窗口限制） */
SqliteStore.prototype.adminRemoveMessage = function (chatId, clientMsgId) {
  var m = this.findMessageInChat(chatId, clientMsgId);
  if (!m) return null;
  m.recalled = true;
  m.text = '';
  m.image = null;
  m.replyTo = null;
  this._saveMessagePayload(m);
  this.db.prepare('UPDATE chats SET updated_at = ? WHERE chat_id = ?').run(Date.now(), m.chatId);
  this.emit({ event: 'message_recalled', seq: this.seq, chatId: m.chatId, message: m });
  return m;
};

SqliteStore.prototype.subscribe = function (fn) {
  var self = this;
  this.listeners.add(fn);
  return function () { self.listeners.delete(fn); };
};

SqliteStore.prototype.close = function () {
  try { this.db.close(); } catch (e) { /* 已关闭 */ }
};

require('./domain').install(SqliteStore.prototype);

module.exports = { SqliteStore: SqliteStore, sqliteAvailable: sqliteAvailable };