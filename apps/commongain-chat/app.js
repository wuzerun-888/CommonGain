/* 共盈沟通 · 消息 / 通讯录 / 广场 社交原型（零依赖，数据仅存本机 localStorage）
 * 定位：共盈生态里的沟通与社交触点——单聊、群聊、好友、动态（广场）。
 * P0 社交完整版：多身份切换、同机多标签页实时同步（BroadcastChannel / storage 事件）、
 *   引用、撤回（2 分钟内）、@提醒、已读回执、图片消息、群公告编辑、群接龙、群投票。
 * 边界：纯前端演示，消息不会真正发给他人；无广告、无算法推荐、不拉人头、不涉及支付。
 */
(function () {
  'use strict';

  var cfg = window.CG_APP_CONFIG;
  var kit = window.CGAppKit;
  var store = kit.createStore(cfg.storagePrefix);
  var seed = window.CG_CHAT_SEED;

  var MIN = 60000;
  var DAY = 86400000;
  var RECALL_MS = 120000;
  var IMG_MAX = 300 * 1024;
  var AVATAR_COLORS = ['#1f7a5c', '#3a6ea5', '#b8622f', '#7a5aa6', '#2f8a8a', '#a64d6b', '#5b7a2f'];
  var ALIAS = { azhen: '阿珍', afu: '阿福', xiaoyu: '小雨' };
  var IDENTITY_IDS = ['me', 'ahe', 'linjian', 'shitou'];

  var ui = { page: 'chats', id: null, replyTo: null, panel: null };
  var actor = null;
  var syncChannel = null;

  function esc(s) { return kit.esc(s); }
  function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* ---------- 身份（本机多身份模拟；actor 按标签页存在 sessionStorage） ---------- */

  function readActor() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        var v = sessionStorage.getItem(cfg.storagePrefix + 'actor');
        if (v) return v;
      }
    } catch (e) { /* 忽略 */ }
    return 'me';
  }

  function currentActor() {
    if (actor == null) actor = readActor();
    return actor;
  }

  function setActor(id) {
    actor = id;
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(cfg.storagePrefix + 'actor', id);
    } catch (e) { /* 忽略 */ }
  }

  function identities() {
    return IDENTITY_IDS.map(function (id) {
      if (id === 'me') return { id: 'me', name: state.nickname, note: '主身份 · 本机使用者' };
      var c = findContact(id);
      return { id: id, name: c ? c.name : (ALIAS[id] || id), note: c ? (c.note + ' · ' + c.tag) : '演示身份（虚构）' };
    });
  }

  function nameOf(id) {
    if (id === 'me') return state.nickname;
    var c = findContact(id);
    if (c) return c.name;
    var i;
    for (i = 0; i < state.suggested.length; i++) if (state.suggested[i].id === id) return state.suggested[i].name;
    for (i = 0; i < state.pending.length; i++) if (state.pending[i].id === id) return state.pending[i].name;
    return ALIAS[id] || id;
  }

  /* ---------- 状态 ---------- */

  function buildInitial() {
    var now = Date.now();
    var chats = seed.chats.map(function (c) {
      var total = c.messages.length;
      var readCount = total - (c.unread || 0);
      return {
        id: c.id,
        type: c.type,
        peer: c.peer || null,
        name: c.name || null,
        members: (c.members || []).slice(),
        notice: c.notice || '',
        updatedAt: now - c.minutesAgo * MIN,
        messages: c.messages.map(function (m, i) {
          var readBy = [m.from];
          if (m.from === 'me') readBy.push('me');
          if (i < readCount) {
            if (m.from !== 'me') readBy.push('me');
            else if (c.type === 'direct' && c.peer) readBy.push(c.peer);
            else readBy = readBy.concat(c.members || []);
          }
          return {
            id: c.id + '-m' + i, from: m.from, text: m.text, at: now - m.minutesAgo * MIN,
            readBy: readBy, type: 'text'
          };
        })
      };
    });
    var moments = seed.moments.map(function (m) {
      return {
        id: m.id,
        author: m.author,
        text: m.text,
        at: now - m.minutesAgo * MIN,
        likes: m.likes.slice(),
        comments: m.comments.map(function (cm, i) {
          return { id: m.id + '-c' + i, author: cm.author, text: cm.text, at: now - cm.minutesAgo * MIN };
        })
      };
    });
    return {
      nickname: '共建者-0421',
      contacts: seed.contacts.map(function (c) { return { id: c.id, name: c.name, note: c.note, tag: c.tag }; }),
      pending: seed.pending.map(function (p) { return { id: p.id, name: p.name, reason: p.reason }; }),
      suggested: seed.suggested.map(function (s) { return { id: s.id, name: s.name, note: s.note, tag: s.tag }; }),
      chats: chats,
      moments: moments,
      score: 0,
      contrib: []
    };
  }

  function load() {
    var saved = store.read('state', null);
    if (saved && Array.isArray(saved.chats) && Array.isArray(saved.moments)) return saved;
    var init = buildInitial();
    store.write('state', init);
    return init;
  }

  var state = null;
  function save() {
    store.write('state', state);
    try { if (syncChannel) syncChannel.postMessage({ t: 'state', at: Date.now() }); } catch (e) { /* 忽略 */ }
  }

  /* ---------- 同机多标签页实时同步 ---------- */

  function onRemoteChange() {
    if (!state) return;
    var saved = store.read('state', null);
    if (!saved) return;
    state = saved;
    var ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName || '')) return;
    render();
  }

  function initSync() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        syncChannel = new BroadcastChannel('cg_chat_sync_' + cfg.storagePrefix);
        syncChannel.onmessage = function () { onRemoteChange(); };
      } catch (e) { syncChannel = null; }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', function (e) {
        if (!e || !e.key || e.key === store.keyOf('state')) onRemoteChange();
      });
    }
  }

  function addContrib(text, delta) {
    state.score += delta;
    state.contrib.unshift({ text: text, delta: delta, at: Date.now() });
    if (state.contrib.length > 60) state.contrib.length = 60;
  }

  function findContact(id) {
    for (var i = 0; i < state.contacts.length; i++) {
      if (state.contacts[i].id === id) return state.contacts[i];
    }
    return null;
  }

  function findChat(id) {
    for (var i = 0; i < state.chats.length; i++) {
      if (state.chats[i].id === id) return state.chats[i];
    }
    return null;
  }

  function findMoment(id) {
    for (var i = 0; i < state.moments.length; i++) {
      if (state.moments[i].id === id) return state.moments[i];
    }
    return null;
  }

  function findMsgById(id) {
    for (var i = 0; i < state.chats.length; i++) {
      var list = state.chats[i].messages;
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === id) return { chat: state.chats[i], msg: list[j] };
      }
    }
    return null;
  }

  function findMsgIn(c, id) {
    for (var i = 0; i < c.messages.length; i++) if (c.messages[i].id === id) return c.messages[i];
    return null;
  }

  function chatTitle(c) {
    if (c.type === 'group') return c.name;
    return nameOf(c.peer);
  }

  function memberCount(c) {
    return c.members.length + 1; /* 加上主身份自己 */
  }

  function inChat(c, id) {
    if (id === 'me') return true;
    if (c.type === 'direct') return c.peer === id;
    return c.members.indexOf(id) >= 0;
  }

  function visibleChats() {
    var a = currentActor();
    return state.chats.filter(function (c) { return inChat(c, a); });
  }

  function lastMessage(c) {
    return c.messages.length ? c.messages[c.messages.length - 1] : null;
  }

  function unreadFor(c, a) {
    var n = 0;
    c.messages.forEach(function (m) {
      if (m.from !== a && (!m.readBy || m.readBy.indexOf(a) < 0)) n += 1;
    });
    return n;
  }

  function snippet(m) {
    if (!m) return '';
    if (m.recalled) return '已撤回';
    if (m.type === 'image') return '[图片]';
    if (m.type === 'chain') return '[接龙] ' + m.title;
    if (m.type === 'poll') return '[投票] ' + m.question;
    return String(m.text || '').slice(0, 40);
  }

  function previewOf(c) {
    var m = lastMessage(c);
    if (!m) return '还没有消息';
    var a = currentActor();
    var who = '';
    if (m.from === a) who = '我：';
    else if (c.type === 'group') who = nameOf(m.from) + '：';
    if (m.recalled) return who + '撤回了一条消息';
    return who + snippet(m);
  }

  function isFriend(id) { return !!findContact(id); }

  /* ---------- 渲染工具 ---------- */

  function avatar(name, size) {
    var ch = String(name || '?').charAt(0);
    var code = 0;
    for (var i = 0; i < name.length; i++) code += name.charCodeAt(i);
    var color = AVATAR_COLORS[code % AVATAR_COLORS.length];
    var cls = size === 'lg' ? 'avatar avatar-lg' : (size === 'sm' ? ' avatar avatar-sm' : ' avatar');
    return '<span class="' + cls.trim() + '" style="background:' + color + '" aria-hidden="true">' + esc(ch) + '</span>';
  }

  function topbar() {
    var a = currentActor();
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">沟</span>' + esc(cfg.name) + '</div>' +
      '<div class="top-meta"><span class="actor-badge" data-action="nav" data-page="me">当前身份：' + esc(nameOf(a)) + '</span>' +
      '<span class="proto-badge">原型 · 本机演示</span></div>' +
      '</header>';
  }

  function nav() {
    var items = [
      { key: 'chats', label: '消息', icon: '✉' },
      { key: 'contacts', label: '通讯录', icon: '☰' },
      { key: 'discover', label: '广场', icon: '◎' },
      { key: 'me', label: '我', icon: '◉' }
    ];
    return '<nav class="bottom-nav">' + items.map(function (it) {
      var active = ui.page === it.key ? ' active' : '';
      var badge = '';
      if (it.key === 'chats') {
        var total = visibleChats().reduce(function (s, c) { return s + unreadFor(c, currentActor()); }, 0);
        if (total > 0) badge = '<i class="nav-dot">' + total + '</i>';
      }
      if (it.key === 'contacts' && state.pending.length > 0) {
        badge = '<i class="nav-dot">' + state.pending.length + '</i>';
      }
      return '<button class="nav-item' + active + '" data-action="nav" data-page="' + it.key + '">' +
        '<span class="nav-icon">' + it.icon + '</span><span>' + it.label + '</span>' + badge + '</button>';
    }).join('') + '</nav>';
  }

  function render() {
    var root = document.getElementById('app');
    var body = '';
    if (ui.page === 'chats') body = renderChats();
    else if (ui.page === 'chat') body = renderChat();
    else if (ui.page === 'contacts') body = renderContacts();
    else if (ui.page === 'profile') body = renderProfile();
    else if (ui.page === 'discover') body = renderDiscover();
    else if (ui.page === 'me') body = renderMe();
    else body = renderRules();
    root.innerHTML = topbar() + body + nav() + kit.complianceFooter(cfg.compliance);
  }

  /* ---------- 消息列表 ---------- */

  function renderChats() {
    var a = currentActor();
    var list = visibleChats().slice().sort(function (x, y) { return y.updatedAt - x.updatedAt; });
    var totalUnread = list.reduce(function (s, c) { return s + unreadFor(c, a); }, 0);
    var rows = list.map(function (c) {
      var title = chatTitle(c);
      var last = lastMessage(c);
      var unread = unreadFor(c, a);
      var unreadHtml = unread > 0 ? '<span class="unread">' + unread + '</span>' : '';
      var groupTag = c.type === 'group' ? '<span class="mini-tag">群聊 · ' + memberCount(c) + ' 人</span>' : '';
      return '<article class="chat-row" data-action="open-chat" data-id="' + c.id + '">' +
        avatar(title) +
        '<div class="chat-main">' +
          '<div class="chat-line"><b>' + esc(title) + '</b>' + groupTag + '<time>' + esc(kit.fmtDate(last ? last.at : c.updatedAt)) + '</time></div>' +
          '<div class="chat-line"><p class="chat-preview">' + esc(previewOf(c)) + '</p>' + unreadHtml + '</div>' +
        '</div>' +
        '</article>';
    }).join('');

    return '<main class="page">' +
      '<div class="page-head"><h1>消息</h1><p>原型演示：消息只保存在本机，不会真正发给对方。' +
        (totalUnread > 0 ? ' 当前有 ' + totalUnread + ' 条未读。' : '') +
        ' 当前身份：' + esc(nameOf(a)) + '；再开一个标签页切到另一位共建者，可以看到同机实时对话。</p></div>' +
      '<div class="notice">这里没有广告位、没有推荐流、没有「拉人进群得奖励」。群聊是共建者商量事情的公共空间；群公告、接龙、投票都是群里的协作工具，不是运营活动。</div>' +
      '<div class="list">' + (rows || '<p class="empty">还没有会话。</p>') + '</div>' +
      '</main>';
  }

  /* ---------- 消息渲染（文字/图片/接龙/投票/引用/撤回/已读/@） ---------- */

  function highlightMentions(text) {
    var html = esc(text);
    var meName = nameOf(currentActor());
    if (!meName) return html;
    var re = new RegExp('@' + escapeReg(esc(meName)), 'g');
    return html.replace(re, '<span class="mention">@' + esc(meName) + '</span>');
  }

  function readReceipt(c, m, mine) {
    if (!mine) return '';
    if (c.type === 'direct') {
      var peerRead = (m.readBy || []).indexOf(c.peer) >= 0;
      return '<span class="receipt' + (peerRead ? ' read' : '') + '">' + (peerRead ? '已读' : '未读') + '</span>';
    }
    var n = (m.readBy || []).filter(function (x) { return x !== m.from; }).length;
    return '<span class="receipt' + (n > 0 ? ' read' : '') + '">' + (n > 0 ? '已读 ' + n + ' 人' : '未读') + '</span>';
  }

  function renderChain(m) {
    var a = currentActor();
    var joined = (m.items || []).some(function (it) { return it.actor === a; });
    var items = (m.items || []).map(function (it, i) {
      return '<li><b>' + (i + 1) + '. ' + esc(it.name) + '</b>' + (it.note ? ' · ' + esc(it.note) : '') + '</li>';
    }).join('');
    return '<div class="bubble bubble-tool">' +
      '<div class="tool-kicker">群接龙</div>' +
      '<b class="tool-title">' + esc(m.title) + '</b>' +
      '<ol class="chain-list">' + items + '</ol>' +
      '<button class="btn btn-sm ' + (joined ? 'btn-ghost' : 'btn-primary') + '" data-action="join-chain" data-id="' + esc(m.id) + '"' + (joined ? ' disabled' : '') + '>' +
        (joined ? '已接龙' : '我要接龙') + '</button>' +
      '</div>';
  }

  function renderPoll(m) {
    var a = currentActor();
    var total = (m.options || []).reduce(function (s, o) { return s + o.votes.length; }, 0);
    var opts = (m.options || []).map(function (o) {
      var n = o.votes.length;
      var pct = total > 0 ? Math.round(n / total * 100) : 0;
      var mine = o.votes.indexOf(a) >= 0;
      return '<button class="poll-opt' + (mine ? ' mine' : '') + '" data-action="vote-poll" data-id="' + esc(m.id) + '" data-opt="' + esc(o.id) + '">' +
        '<span class="poll-label">' + esc(o.text) + (mine ? ' ✓' : '') + '</span>' +
        '<span class="poll-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="poll-num">' + n + ' 票</span>' +
        '</button>';
    }).join('');
    return '<div class="bubble bubble-tool">' +
      '<div class="tool-kicker">群投票</div>' +
      '<b class="tool-title">' + esc(m.question) + '</b>' +
      '<div class="poll-list">' + opts + '</div>' +
      '<span class="poll-foot">一人一票，可改票 · 共 ' + total + ' 票</span>' +
      '</div>';
  }

  function renderMessage(c, m) {
    var a = currentActor();
    var mine = m.from === a;
    var who = nameOf(m.from);
    var sender = (!mine && c.type === 'group') ? '<span class="sender">' + esc(who) + '</span>' : '';
    var body = '';
    if (m.recalled) {
      body = '<div class="bubble recalled">已撤回一条消息</div>';
    } else if (m.type === 'chain') {
      body = renderChain(m);
    } else if (m.type === 'poll') {
      body = renderPoll(m);
    } else {
      body = '<div class="bubble">';
      if (m.reply) {
        body += '<div class="quote"><b>' + esc(nameOf(m.reply.from)) + '：</b>' + esc((m.reply.text || '').slice(0, 40)) + '</div>';
      }
      if (m.type === 'image' && m.image) {
        body += '<img class="msg-img" src="' + esc(m.image) + '" alt="图片消息">';
      } else {
        body += '<span class="bubble-text">' + highlightMentions(m.text) + '</span>';
      }
      body += '</div>';
    }
    var canRecall = mine && !m.recalled && (Date.now() - m.at <= RECALL_MS);
    var actions = '';
    if (!m.recalled) {
      actions = '<span class="msg-actions">' +
        '<button class="msg-op" data-action="reply" data-id="' + esc(m.id) + '">引用</button>' +
        (canRecall ? '<button class="msg-op" data-action="recall" data-id="' + esc(m.id) + '">撤回</button>' : '') +
        '</span>';
    }
    return '<div class="msg ' + (mine ? 'msg-me' : 'msg-other') + '">' +
      avatar(who, 'sm') +
      '<div class="msg-body">' + sender + body +
        '<div class="msg-meta"><time class="msg-time">' + esc(kit.fmtDate(m.at)) + '</time>' + readReceipt(c, m, mine) + actions + '</div>' +
      '</div>' +
      '</div>';
  }

  /* ---------- 聊天详情 ---------- */

  function renderPanel(c) {
    if (!c || !ui.panel) return '';
    if (ui.panel === 'notice') {
      return '<section class="card block panel-form">' +
        '<h2 class="block-title">编辑群公告</h2>' +
        '<textarea id="notice-input" rows="3" maxlength="200" placeholder="群公告：说清主题与边界，不刷屏、不发广告">' + esc(c.notice || '') + '</textarea>' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-notice" data-id="' + c.id + '">保存公告</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    if (ui.panel === 'chain') {
      return '<section class="card block panel-form">' +
        '<h2 class="block-title">发起群接龙</h2>' +
        '<input id="chain-title" maxlength="40" placeholder="接龙主题，例如：周末一起去核对价目表" autocomplete="off">' +
        '<input id="chain-first" maxlength="40" placeholder="你的备注（可选），例如：我带相机" autocomplete="off">' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-chain" data-id="' + c.id + '">发起接龙</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    if (ui.panel === 'poll') {
      return '<section class="card block panel-form">' +
        '<h2 class="block-title">发起群投票</h2>' +
        '<input id="poll-question" maxlength="60" placeholder="投票问题，例如：周末几点集合？" autocomplete="off">' +
        '<input id="poll-options" maxlength="120" placeholder="选项用 / 分隔，例如：上午 9 点 / 下午 3 点（2-6 项）" autocomplete="off">' +
        '<div class="panel-actions"><button class="btn btn-primary btn-sm" data-action="submit-poll" data-id="' + c.id + '">发起投票</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="">取消</button></div></section>';
    }
    return '';
  }

  function renderChat() {
    var c = findChat(ui.id);
    if (!c) return '<main class="page"><p class="empty">会话不存在。</p></main>';
    var title = chatTitle(c);
    var msgs = c.messages.map(function (m) { return renderMessage(c, m); }).join('');

    var head = '<div class="chat-head">' +
      '<button class="back-btn" data-action="nav" data-page="chats">← 消息</button>' +
      '<div class="chat-title"><b>' + esc(title) + '</b>' +
        (c.type === 'group' ? '<span class="muted small">群聊 · ' + memberCount(c) + ' 人</span>' : '<span class="muted small">' + esc((findContact(c.peer) || {}).note || '') + '</span>') +
      '</div>' +
      (c.type === 'group'
        ? '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'notice' ? '' : 'notice') + '">公告</button>'
        : (isFriend(c.peer) ? '<button class="btn btn-ghost btn-sm" data-action="open-profile" data-id="' + c.peer + '">主页</button>' : '')) +
      '</div>';

    var notice = c.type === 'group' && c.notice
      ? '<div class="group-notice"><b>群公告</b><p>' + esc(c.notice) + '</p></div>'
      : '';

    var replyBar = '';
    if (ui.replyTo) {
      var tm = findMsgIn(c, ui.replyTo);
      if (tm) {
        replyBar = '<div class="reply-bar"><span>引用 ' + esc(nameOf(tm.from)) + '：' + esc(snippet(tm)) + '</span>' +
          '<button class="msg-op" data-action="cancel-reply">取消</button></div>';
      }
    }

    var mentionBar = '';
    if (c.type === 'group') {
      var mentionIds = c.members.concat(['me']).filter(function (id) { return id !== currentActor(); });
      mentionBar = '<div class="mention-row"><span class="muted small">@</span>' + mentionIds.map(function (id) {
        return '<button class="chip chip-sm" data-action="mention" data-id="' + esc(id) + '">' + esc(nameOf(id)) + '</button>';
      }).join('') + '</div>';
    }

    var tools = '<div class="compose-tools">' +
      (c.type === 'group'
        ? '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'chain' ? '' : 'chain') + '">接龙</button>' +
          '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'poll' ? '' : 'poll') + '">投票</button>' +
          '<button class="btn btn-ghost btn-sm" data-action="panel" data-panel="' + (ui.panel === 'notice' ? '' : 'notice') + '">群公告</button>'
        : '') +
      '<button class="btn btn-ghost btn-sm" data-action="pick-image">图片</button>' +
      '<input type="file" id="img-file" accept="image/*" class="hidden-file">' +
      '</div>';

    return '<main class="page chat-page">' + head + notice +
      renderPanel(c) +
      '<div class="msgs">' + (msgs || '<p class="empty">还没有消息，说第一句吧。</p>') + '</div>' +
      '<div class="composer-wrap">' + replyBar + tools +
      '<div class="composer">' +
        '<input id="msg-input" maxlength="200" placeholder="以 ' + esc(nameOf(currentActor())) + ' 的身份说点什么（仅本机演示）" autocomplete="off">' +
        '<button class="btn btn-primary btn-sm" data-action="send" data-id="' + c.id + '">发送</button>' +
      '</div></div>' +
      '</main>';
  }

  /* ---------- 通讯录 ---------- */

  function renderContacts() {
    var pendingHtml = state.pending.map(function (p) {
      return '<div class="contact-row">' + avatar(p.name) +
        '<div class="contact-main"><b>' + esc(p.name) + '</b><p class="muted small">' + esc(p.reason) + '</p></div>' +
        '<button class="btn btn-primary btn-sm" data-action="accept" data-id="' + p.id + '">接受</button>' +
        '</div>';
    }).join('') || '<p class="empty">暂无新的好友申请。</p>';

    var suggestedHtml = state.suggested.filter(function (s) { return !isFriend(s.id); }).map(function (s) {
      return '<div class="contact-row">' + avatar(s.name) +
        '<div class="contact-main"><b>' + esc(s.name) + '</b><p class="muted small">' + esc(s.note) + ' · ' + esc(s.tag) + '</p></div>' +
        '<button class="btn btn-ghost btn-sm" data-action="add-friend" data-id="' + s.id + '">添加</button>' +
        '</div>';
    }).join('') || '<p class="empty">推荐列表里的人都已经是好友了。</p>';

    var friendsHtml = state.contacts.map(function (c) {
      return '<div class="contact-row" data-action="open-profile" data-id="' + c.id + '">' + avatar(c.name) +
        '<div class="contact-main"><b>' + esc(c.name) + '</b><p class="muted small">' + esc(c.note) + ' · ' + esc(c.tag) + '</p></div>' +
        '<span class="chevron">›</span>' +
        '</div>';
    }).join('') || '<p class="empty">还没有好友，从推荐里添加几位共建者。</p>';

    return '<main class="page">' +
      '<div class="page-head"><h1>通讯录</h1><p>好友是双向确认的关系，不是「关注」也不是「粉丝」；不读取你的手机通讯录。</p></div>' +
      '<section class="card block"><h2 class="block-title">新的朋友</h2>' + pendingHtml + '</section>' +
      '<section class="card block"><h2 class="block-title">推荐共建者</h2>' + suggestedHtml + '</section>' +
      '<section class="card block"><h2 class="block-title">我的好友（' + state.contacts.length + '）</h2>' + friendsHtml + '</section>' +
      '</main>';
  }

  /* ---------- 个人主页 ---------- */

  function renderProfile() {
    var c = findContact(ui.id);
    if (!c) return '<main class="page"><p class="empty">这位共建者不存在或尚未添加为好友。</p></main>';
    var groups = state.chats.filter(function (ch) {
      return ch.type === 'group' && ch.members.indexOf(c.id) >= 0;
    }).map(function (ch) { return '<li>' + esc(ch.name) + '</li>'; }).join('') || '<li class="muted">暂无共同群聊</li>';
    var posts = state.moments.filter(function (m) { return m.author === c.name; }).map(function (m) {
      return '<div class="mini-post"><p>' + esc(m.text) + '</p><span class="muted small">' + esc(kit.fmtDate(m.at)) + ' · ♥ ' + m.likes.length + '</span></div>';
    }).join('') || '<p class="empty">还没有发布过动态。</p>';

    return '<main class="page">' +
      '<button class="back-btn" data-action="nav" data-page="contacts">← 通讯录</button>' +
      '<section class="card block profile-card">' +
        avatar(c.name, 'lg') +
        '<h1>' + esc(c.name) + '</h1>' +
        '<p class="muted">' + esc(c.note) + ' · ' + esc(c.tag) + '</p>' +
        '<div class="profile-actions">' +
          '<button class="btn btn-primary btn-sm" data-action="start-chat" data-id="' + c.id + '">发消息</button>' +
        '</div>' +
      '</section>' +
      '<section class="card block"><h2 class="block-title">共同群聊</h2><ul class="rule-bullets">' + groups + '</ul></section>' +
      '<section class="card block"><h2 class="block-title">TA 的动态</h2>' + posts + '</section>' +
      '</main>';
  }

  /* ---------- 广场（动态） ---------- */

  function renderDiscover() {
    var list = state.moments.slice().sort(function (a, b) { return b.at - a.at; });
    var cards = list.map(function (m) {
      var liked = m.likes.indexOf(state.nickname) >= 0;
      var likesHtml = m.likes.length
        ? '<div class="likes">♥ ' + m.likes.map(esc).join('、') + '</div>'
        : '';
      var commentsHtml = m.comments.map(function (cm) {
        return '<div class="moment-comment"><b>' + esc(cm.author) + '：</b>' + esc(cm.text) + '</div>';
      }).join('');
      return '<article class="card moment">' +
        '<div class="moment-head">' + avatar(m.author, 'sm') +
          '<div><b>' + esc(m.author) + '</b><span class="muted small"> · ' + esc(kit.fmtDate(m.at)) + '</span></div>' +
        '</div>' +
        '<p class="moment-text">' + esc(m.text) + '</p>' +
        '<div class="moment-actions">' +
          '<button class="like-btn' + (liked ? ' on' : '') + '" data-action="like" data-id="' + m.id + '">' +
            (liked ? '♥ 已赞' : '♡ 赞') + ' ' + m.likes.length + '</button>' +
          '<span class="muted small">' + m.comments.length + ' 条评论</span>' +
        '</div>' +
        likesHtml + commentsHtml +
        '<div class="comment-form">' +
          '<input id="cmt-' + m.id + '" maxlength="120" placeholder="友善评论（仅本机演示）" autocomplete="off">' +
          '<button class="btn btn-ghost btn-sm" data-action="comment-moment" data-id="' + m.id + '">评论</button>' +
        '</div>' +
        '</article>';
    }).join('');

    return '<main class="page">' +
      '<div class="page-head"><h1>广场</h1><p>像朋友圈一样分享近况，但按时间排序、没有算法推荐、没有广告；点赞和评论都公开可见。</p></div>' +
      '<section class="card block composer-card">' +
        '<textarea id="moment-input" rows="2" maxlength="300" placeholder="分享一条真实体验或近况（贡献 +1 预演）"></textarea>' +
        '<button class="btn btn-primary btn-sm" data-action="post-moment">发布动态</button>' +
      '</section>' +
      '<div class="moments">' + (cards || '<p class="empty">广场还没有动态。</p>') + '</div>' +
      '</main>';
  }

  /* ---------- 我 ---------- */

  function renderMe() {
    var a = currentActor();
    var myName = nameOf(a);
    var myPosts = state.moments.filter(function (m) { return m.author === myName; });
    var myPostsHtml = myPosts.map(function (m) {
      return '<div class="mini-post"><p>' + esc(m.text) + '</p><span class="muted small">' + esc(kit.fmtDate(m.at)) + ' · ♥ ' + m.likes.length + ' · 评论 ' + m.comments.length + '</span></div>';
    }).join('') || '<p class="empty">你还没有发布过动态。</p>';
    var contribHtml = state.contrib.map(function (c) {
      return '<div class="mini-row"><span>' + esc(c.text) + '</span><em>+' + c.delta + ' · ' + esc(kit.fmtDate(c.at)) + '</em></div>';
    }).join('') || '<p class="empty">发消息、发布动态、评论后会在这里留下记录。</p>';
    var groupCount = visibleChats().filter(function (c) { return c.type === 'group'; }).length;

    var identityHtml = identities().map(function (it) {
      var cur = it.id === a;
      return '<button class="identity-row' + (cur ? ' current' : '') + '" data-action="switch-actor" data-id="' + esc(it.id) + '">' +
        avatar(it.name, 'sm') +
        '<span class="identity-main"><b>' + esc(it.name) + '</b><span>' + esc(it.note) + '</span></span>' +
        (cur ? '<em class="current-tag">当前</em>' : '<span class="chevron">›</span>') +
        '</button>';
    }).join('');

    return '<main class="page">' +
      '<div class="page-head"><h1>我</h1><p>贡献分是参与记录，不是金额、不可交易、不承诺收益。</p></div>' +
      '<section class="card block profile-card">' +
        avatar(myName, 'lg') +
        '<h1>' + esc(myName) + '</h1>' +
        '<p class="muted small">' + (a === 'me'
          ? '等额成员资格（规划中） · 昵称可改，不要求真实姓名；原型不收集手机号与通讯录。'
          : '演示身份（虚构） · 仅用于本机多身份体验，不代表真实账号。') + '</p>' +
        '<div class="profile-actions">' + (a === 'me' ? '<button class="btn btn-ghost btn-sm" data-action="edit-nick">修改昵称</button>' : '') + '</div>' +
        '<div class="stats">' +
          '<div><b>' + state.contacts.length + '</b><span>好友</span></div>' +
          '<div><b>' + groupCount + '</b><span>群聊</span></div>' +
          '<div><b>' + state.score + '</b><span>贡献分（预演）</span></div>' +
        '</div>' +
      '</section>' +
      '<section class="card block">' +
        '<h2 class="block-title">身份切换（本机多身份模拟）</h2>' +
        '<p class="muted small">同一台设备上模拟多位共建者：切换后，你发的消息以该身份署名，视角也随之切换。再开一个标签页选择另一位身份，两边消息通过 BroadcastChannel / storage 事件实时同步，可用来体验「双人对话」。正式多账号需要服务端账号体系。</p>' +
        '<div class="identity-list">' + identityHtml + '</div>' +
      '</section>' +
      '<section class="card block">' +
        '<h2 class="block-title">使用者即所有者（规划中）</h2>' +
        '<p class="muted small">平台由使用它的人共同拥有：每位实名使用者与参与共建者各获一份等额成员资格，不可转让、不可交易、不承诺收益；一人一票参与治理，贡献记录决定贡献分账资格（可能为零）。</p>' +
      '</section>' +
      '<section class="card block"><h2 class="block-title">我的动态</h2>' + myPostsHtml + '</section>' +
      '<section class="card block"><h2 class="block-title">贡献记录</h2>' + contribHtml + '</section>' +
      '<button class="btn btn-ghost" data-action="nav" data-page="rules">沟通边界与规则</button>' +
      '<button class="btn btn-danger-ghost" data-action="reset">重置演示数据</button>' +
      '</main>';
  }

  /* ---------- 规则与边界 ---------- */

  function renderRules() {
    return '<main class="page">' +
      '<button class="back-btn" data-action="nav" data-page="me">← 返回</button>' +
      '<div class="page-head"><h1>沟通边界与规则</h1><p>共盈沟通是共盈生态里的一个沟通触点，不替代任何现有通讯工具，也不做对抗性比较。</p></div>' +
      '<section class="card block"><h2 class="block-title">社交功能做什么</h2>' +
        '<ul class="rule-bullets">' +
          '<li>单聊与群聊：和共建者商量事情，群公告置顶；支持引用、撤回（2 分钟内）、@提醒、已读回执与图片消息；</li>' +
          '<li>群协作工具：接龙、群投票、群公告编辑，都是成员共同维护的商量工具，不设奖励、不做拉新；</li>' +
          '<li>多身份体验：本机可切换演示身份、多标签页实时对话，用来验证社交交互；</li>' +
          '<li>通讯录：好友须双向确认，不读取手机通讯录；</li>' +
          '<li>广场动态：按时间排序，可点赞、评论，不设算法推荐与广告位；</li>' +
          '<li>贡献记录：发言、发布动态、评论记贡献分（预演，非金额）。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">明确不做</h2>' +
        '<ul class="rule-bullets">' +
          '<li>不搞多级分销、拉人头奖励、邀请返利；</li>' +
          '<li>不设广告竞价、不卖流量位、不做用户画像推荐；</li>' +
          '<li>不涉及支付、红包、转账或任何资金往来；</li>' +
          '<li>不收集手机号、通讯录与位置，消息仅存本机浏览器；</li>' +
          '<li>不允许攻击个人、企业或群体；违规处置按提醒 → 限制 → 暂停 → 移除，可申诉。</li>' +
        '</ul></section>' +
      '<section class="card block"><h2 class="block-title">原型限制</h2>' +
        '<p class="muted">当前是纯前端演示：没有服务端、没有推送，所有联系人、群聊与动态都是虚构种子数据，你发送的消息只保存在本机，不会真正送达；本机多标签页同步只是同一浏览器内的模拟，不是真正的即时通讯。正式版本需要账号体系、实名与内容治理等合规评估后才能讨论。</p></section>' +
      '<section class="card block"><h2 class="block-title">平台归谁：使用者即所有者</h2>' +
        '<ul class="rule-bullets">' +
          '<li>平台由使用它的人共同拥有，不是由少数出资者拥有；</li>' +
          '<li>每位实名使用者与参与共建者各获一份等额成员资格（规划中），一人一票，不按出资或贡献加权票数；</li>' +
          '<li>成员资格不可转让、不可交易、不承诺收益，不构成证券或出资凭证；</li>' +
          '<li>贡献记录决定贡献分账资格：来自当期真实收入、按贡献计算，可能为零。</li>' +
        '</ul></section>' +
      '</main>';
  }

  /* ---------- 交互 ---------- */

  function handleAction(action, el) {
    var id = el.getAttribute('data-id');

    if (action === 'nav') {
      ui.page = el.getAttribute('data-page');
      ui.id = null;
      ui.replyTo = null;
      ui.panel = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'open-chat') {
      var c = findChat(id);
      if (!c) return;
      markRead(c);
      save();
      ui.page = 'chat';
      ui.id = id;
      ui.replyTo = null;
      ui.panel = null;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'send') { sendMessage(id); return; }
    if (action === 'reply') { ui.replyTo = id; render(); return; }
    if (action === 'cancel-reply') { ui.replyTo = null; render(); return; }
    if (action === 'recall') { recallMessage(id); return; }
    if (action === 'mention') { insertMention(id); return; }
    if (action === 'pick-image') {
      var inp = document.getElementById('img-file');
      if (inp && typeof inp.click === 'function') inp.click();
      return;
    }
    if (action === 'panel') { ui.panel = el.getAttribute('data-panel') || null; render(); return; }
    if (action === 'submit-chain') { submitChain(id); return; }
    if (action === 'join-chain') { joinChain(id); return; }
    if (action === 'submit-poll') { submitPoll(id); return; }
    if (action === 'vote-poll') { votePoll(id, el.getAttribute('data-opt')); return; }
    if (action === 'submit-notice') { submitNotice(id); return; }
    if (action === 'switch-actor') { switchActor(id); return; }
    if (action === 'open-profile') {
      ui.page = 'profile';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'start-chat') { startDirectChat(id); return; }
    if (action === 'accept') { acceptPending(id); return; }
    if (action === 'add-friend') { addFriend(id); return; }
    if (action === 'like') { toggleLike(id); return; }
    if (action === 'comment-moment') { commentMoment(id); return; }
    if (action === 'post-moment') { postMoment(); return; }
    if (action === 'edit-nick') {
      var name = window.prompt ? window.prompt('修改昵称（不要求真实姓名）', state.nickname) : null;
      if (name && name.trim()) {
        var old = state.nickname;
        var next = name.trim().slice(0, 16);
        state.nickname = next;
        state.moments.forEach(function (m) {
          if (m.author === old) m.author = next;
          m.likes = m.likes.map(function (l) { return l === old ? next : l; });
        });
        save();
        render();
      }
      return;
    }
    if (action === 'reset') {
      if (window.confirm && !window.confirm('重置后本机所有消息、好友、动态与贡献记录将恢复为演示数据，确定吗？')) return;
      state = buildInitial();
      save();
      ui.page = 'chats';
      ui.id = null;
      ui.replyTo = null;
      ui.panel = null;
      kit.toast('已重置为演示数据');
      render();
    }
  }

  function markRead(c) {
    var a = currentActor();
    c.messages.forEach(function (m) {
      if (!m.readBy) m.readBy = [];
      if (m.readBy.indexOf(m.from) < 0) m.readBy.push(m.from);
      if (m.from !== a && m.readBy.indexOf(a) < 0) m.readBy.push(a);
      if (m.from === a && m.readBy.indexOf(a) < 0) m.readBy.push(a);
    });
  }

  function sendMessage(chatId) {
    var c = findChat(chatId);
    if (!c) return;
    var a = currentActor();
    var input = document.getElementById('msg-input');
    var text = input ? String(input.value || '').trim() : '';
    if (!text) { kit.toast('写点什么再发送'); return; }
    var now = Date.now();
    var m = { id: c.id + '-u' + now, from: a, text: text.slice(0, 200), type: 'text', at: now, readBy: [a] };
    if (ui.replyTo) {
      var target = findMsgIn(c, ui.replyTo);
      if (target && !target.recalled) m.reply = { id: target.id, from: target.from, text: snippet(target) };
      ui.replyTo = null;
    }
    c.messages.push(m);
    c.updatedAt = now;
    addContrib('在「' + chatTitle(c) + '」发言', 1);
    save();
    kit.toast('已发送（仅本机演示，贡献 +1 预演）');
    render();
  }

  function recallMessage(msgId) {
    var found = findMsgById(msgId);
    if (!found) return;
    var m = found.msg;
    if (m.from !== currentActor()) { kit.toast('只能撤回自己发的消息'); return; }
    if (Date.now() - m.at > RECALL_MS) { kit.toast('超过 2 分钟，不能撤回'); return; }
    m.recalled = true;
    m.text = '';
    delete m.image;
    delete m.reply;
    found.chat.updatedAt = Date.now();
    save();
    kit.toast('已撤回');
    render();
  }

  function insertMention(id) {
    var input = document.getElementById('msg-input');
    if (!input) return;
    var name = nameOf(id);
    input.value = String(input.value || '') + '@' + name + ' ';
    kit.toast('已插入 @' + name);
  }

  function handleImageFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { kit.toast('只能发送图片文件'); return; }
    if (file.size > IMG_MAX) { kit.toast('图片请小于 300KB（原型仅保存在本机）'); return; }
    if (typeof FileReader === 'undefined') { kit.toast('当前环境不支持读取图片'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var c = findChat(ui.id);
      if (!c) return;
      var a = currentActor();
      var now = Date.now();
      c.messages.push({ id: c.id + '-img' + now, from: a, text: '', type: 'image', image: String(reader.result || ''), at: now, readBy: [a] });
      c.updatedAt = now;
      addContrib('在「' + chatTitle(c) + '」发送图片', 1);
      save();
      kit.toast('图片已发送（仅本机演示，贡献 +1 预演）');
      render();
    };
    reader.readAsDataURL(file);
  }

  function switchActor(id) {
    if (id !== 'me' && !findContact(id)) return;
    if (id === currentActor()) { kit.toast('已经是当前身份'); return; }
    setActor(id);
    ui.id = null;
    ui.replyTo = null;
    ui.panel = null;
    kit.toast('已切换身份：' + nameOf(id) + '（可再开一个标签页用另一身份实时对话）');
    render();
  }

  function submitChain(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var titleEl = document.getElementById('chain-title');
    var noteEl = document.getElementById('chain-first');
    var title = titleEl ? String(titleEl.value || '').trim() : '';
    var note = noteEl ? String(noteEl.value || '').trim() : '';
    if (title.length < 2) { kit.toast('接龙主题至少写 2 个字'); return; }
    var a = currentActor();
    var now = Date.now();
    c.messages.push({
      id: c.id + '-ch' + now, from: a, text: '', type: 'chain', title: title.slice(0, 40), at: now, readBy: [a],
      items: [{ actor: a, name: nameOf(a), note: note.slice(0, 40) }]
    });
    c.updatedAt = now;
    ui.panel = null;
    addContrib('发起群接龙：' + title.slice(0, 12), 1);
    save();
    kit.toast('接龙已发起（贡献 +1 预演）');
    render();
  }

  function joinChain(msgId) {
    var found = findMsgById(msgId);
    if (!found || found.msg.type !== 'chain') return;
    var a = currentActor();
    var m = found.msg;
    for (var i = 0; i < m.items.length; i++) {
      if (m.items[i].actor === a) { kit.toast('你已经接龙过了'); return; }
    }
    m.items.push({ actor: a, name: nameOf(a), note: '' });
    found.chat.updatedAt = Date.now();
    addContrib('参与群接龙：' + String(m.title).slice(0, 12), 1);
    save();
    kit.toast('已接龙（贡献 +1 预演）');
    render();
  }

  function submitPoll(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var qEl = document.getElementById('poll-question');
    var oEl = document.getElementById('poll-options');
    var q = qEl ? String(qEl.value || '').trim() : '';
    var raw = oEl ? String(oEl.value || '') : '';
    if (q.length < 2) { kit.toast('投票问题至少写 2 个字'); return; }
    var parts = raw.split(/[\/／|｜\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length < 2 || parts.length > 6) { kit.toast('请写 2-6 个选项，用 / 分隔'); return; }
    var a = currentActor();
    var now = Date.now();
    var options = parts.map(function (t, i) { return { id: 'o' + (i + 1), text: t.slice(0, 20), votes: [] }; });
    c.messages.push({
      id: c.id + '-pl' + now, from: a, text: '', type: 'poll', question: q.slice(0, 60), options: options, at: now, readBy: [a]
    });
    c.updatedAt = now;
    ui.panel = null;
    addContrib('发起群投票：' + q.slice(0, 12), 1);
    save();
    kit.toast('投票已发起（贡献 +1 预演）');
    render();
  }

  function votePoll(msgId, optId) {
    var found = findMsgById(msgId);
    if (!found || found.msg.type !== 'poll') return;
    var m = found.msg;
    var a = currentActor();
    var opt = null;
    var hadVoted = false;
    m.options.forEach(function (o) {
      if (o.id === optId) opt = o;
      var idx = o.votes.indexOf(a);
      if (idx >= 0) { hadVoted = true; if (o.id !== optId) o.votes.splice(idx, 1); }
    });
    if (!opt) return;
    if (opt.votes.indexOf(a) >= 0) { kit.toast('你已经投给这个选项了'); return; }
    opt.votes.push(a);
    found.chat.updatedAt = Date.now();
    if (!hadVoted) addContrib('参与群投票：' + String(m.question).slice(0, 12), 1);
    save();
    kit.toast('已投票：' + opt.text + '（可改票）');
    render();
  }

  function submitNotice(chatId) {
    var c = findChat(chatId);
    if (!c || c.type !== 'group') return;
    var el = document.getElementById('notice-input');
    var text = el ? String(el.value || '').trim() : '';
    if (text.length < 4) { kit.toast('群公告至少写 4 个字'); return; }
    c.notice = text.slice(0, 200);
    ui.panel = null;
    addContrib('更新群公告', 1);
    save();
    kit.toast('群公告已更新（贡献 +1 预演）');
    render();
  }

  function startDirectChat(contactId) {
    if (!findContact(contactId)) return;
    var a = currentActor();
    var found = null;
    for (var i = 0; i < state.chats.length; i++) {
      var ch = state.chats[i];
      if (ch.type === 'direct' && ((ch.peer === contactId && a === 'me') || (ch.peer === a && contactId === 'me') || ch.peer === contactId)) { found = ch; break; }
    }
    if (!found) {
      found = {
        id: 'u-' + contactId + '-' + Date.now(),
        type: 'direct',
        peer: contactId,
        name: null,
        members: [],
        notice: '',
        updatedAt: Date.now(),
        messages: []
      };
      state.chats.push(found);
      save();
    }
    markRead(found);
    save();
    ui.page = 'chat';
    ui.id = found.id;
    ui.replyTo = null;
    ui.panel = null;
    render();
  }

  function acceptPending(id) {
    var idx = -1;
    for (var i = 0; i < state.pending.length; i++) {
      if (state.pending[i].id === id) { idx = i; break; }
    }
    if (idx < 0) return;
    var p = state.pending.splice(idx, 1)[0];
    if (!isFriend(p.id)) {
      var s = null;
      for (var j = 0; j < state.suggested.length; j++) {
        if (state.suggested[j].id === p.id) { s = state.suggested[j]; break; }
      }
      state.contacts.push({ id: p.id, name: p.name, note: s ? s.note : '新朋友', tag: s ? s.tag : '朋友' });
    }
    addContrib('通过好友申请：' + p.name, 1);
    save();
    kit.toast('已添加 ' + p.name + ' 为好友（贡献 +1 预演）');
    render();
  }

  function addFriend(id) {
    if (isFriend(id)) { kit.toast('已经是好友了'); return; }
    var s = null;
    for (var i = 0; i < state.suggested.length; i++) {
      if (state.suggested[i].id === id) { s = state.suggested[i]; break; }
    }
    if (!s) return;
    state.contacts.push({ id: s.id, name: s.name, note: s.note, tag: s.tag });
    addContrib('添加好友：' + s.name, 1);
    save();
    kit.toast('已添加 ' + s.name + '（贡献 +1 预演）');
    render();
  }

  function toggleLike(momentId) {
    var m = findMoment(momentId);
    if (!m) return;
    var idx = m.likes.indexOf(state.nickname);
    if (idx >= 0) {
      m.likes.splice(idx, 1);
      kit.toast('已取消点赞');
    } else {
      m.likes.push(state.nickname);
      kit.toast('已点赞');
    }
    save();
    render();
  }

  function commentMoment(momentId) {
    var m = findMoment(momentId);
    if (!m) return;
    var input = document.getElementById('cmt-' + momentId);
    var text = input ? String(input.value || '').trim() : '';
    if (text.length < 2) { kit.toast('评论至少写 2 个字'); return; }
    m.comments.push({ id: m.id + '-c' + Date.now(), author: state.nickname, text: text.slice(0, 120), at: Date.now() });
    addContrib('评论了一条动态', 1);
    save();
    kit.toast('已评论（贡献 +1 预演）');
    render();
  }

  function postMoment() {
    var input = document.getElementById('moment-input');
    var text = input ? String(input.value || '').trim() : '';
    if (text.length < 4) { kit.toast('动态至少写 4 个字'); return; }
    state.moments.unshift({
      id: 'u-m' + Date.now(),
      author: state.nickname,
      text: text.slice(0, 300),
      at: Date.now(),
      likes: [],
      comments: []
    });
    addContrib('发布了一条动态', 1);
    save();
    kit.toast('已发布（贡献 +1 预演）');
    render();
  }

  function init() {
    state = load();
    initSync();
    var root = document.getElementById('app');
    root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      handleAction(el.getAttribute('data-action'), el);
    });
    root.addEventListener('change', function (e) {
      var t = e && e.target;
      if (t && t.id === 'img-file') {
        var file = t.files && t.files[0];
        if (file) handleImageFile(file);
      }
    });
    render();
  }

  if (typeof document !== 'undefined') init();
})();
