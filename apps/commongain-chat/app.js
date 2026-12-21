/* 共盈沟通 · 消息 / 通讯录 / 广场 社交原型（零依赖，数据仅存本机 localStorage）
 * 定位：共盈生态里的沟通与社交触点——单聊、群聊、好友、动态（广场）。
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
  var AVATAR_COLORS = ['#1f7a5c', '#3a6ea5', '#b8622f', '#7a5aa6', '#2f8a8a', '#a64d6b', '#5b7a2f'];

  var ui = { page: 'chats', id: null };

  function esc(s) { return kit.esc(s); }

  /* ---------- 状态 ---------- */

  function buildInitial() {
    var now = Date.now();
    var chats = seed.chats.map(function (c) {
      return {
        id: c.id,
        type: c.type,
        peer: c.peer || null,
        name: c.name || null,
        members: (c.members || []).slice(),
        notice: c.notice || '',
        unread: c.unread || 0,
        updatedAt: now - c.minutesAgo * MIN,
        messages: c.messages.map(function (m, i) {
          return { id: c.id + '-m' + i, from: m.from, text: m.text, at: now - m.minutesAgo * MIN };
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
  function save() { store.write('state', state); }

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

  function chatTitle(c) {
    if (c.type === 'group') return c.name;
    var p = findContact(c.peer);
    return p ? p.name : '未知联系人';
  }

  function memberCount(c) {
    return c.members.length + 1; /* 加上自己 */
  }

  function lastMessage(c) {
    return c.messages.length ? c.messages[c.messages.length - 1] : null;
  }

  function previewOf(c) {
    var m = lastMessage(c);
    if (!m) return '还没有消息';
    var who = '';
    if (m.from === 'me') who = '我：';
    else if (c.type === 'group') {
      var p = findContact(m.from);
      who = (p ? p.name : m.from) + '：';
    }
    return who + m.text;
  }

  function isFriend(id) { return !!findContact(id); }

  /* ---------- 渲染工具 ---------- */

  function avatar(name, size) {
    var ch = String(name || '?').charAt(0);
    var code = 0;
    for (var i = 0; i < name.length; i++) code += name.charCodeAt(i);
    var color = AVATAR_COLORS[code % AVATAR_COLORS.length];
    var cls = size === 'lg' ? ' avatar avatar-lg' : (size === 'sm' ? ' avatar avatar-sm' : ' avatar');
    return '<span class="' + cls.trim() + '" style="background:' + color + '" aria-hidden="true">' + esc(ch) + '</span>';
  }

  function topbar() {
    return '<header class="topbar">' +
      '<div class="brand"><span class="brand-mark">沟</span>' + esc(cfg.name) + '</div>' +
      '<span class="proto-badge">原型 · 本机演示</span>' +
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
        var total = state.chats.reduce(function (s, c) { return s + (c.unread || 0); }, 0);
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
    var list = state.chats.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var totalUnread = list.reduce(function (s, c) { return s + (c.unread || 0); }, 0);
    var rows = list.map(function (c) {
      var title = chatTitle(c);
      var last = lastMessage(c);
      var unread = c.unread > 0 ? '<span class="unread">' + c.unread + '</span>' : '';
      var groupTag = c.type === 'group' ? '<span class="mini-tag">群聊 · ' + memberCount(c) + ' 人</span>' : '';
      return '<article class="chat-row" data-action="open-chat" data-id="' + c.id + '">' +
        avatar(title) +
        '<div class="chat-main">' +
          '<div class="chat-line"><b>' + esc(title) + '</b>' + groupTag + '<time>' + esc(kit.fmtDate(last ? last.at : c.updatedAt)) + '</time></div>' +
          '<div class="chat-line"><p class="chat-preview">' + esc(previewOf(c)) + '</p>' + unread + '</div>' +
        '</div>' +
        '</article>';
    }).join('');

    return '<main class="page">' +
      '<div class="page-head"><h1>消息</h1><p>原型演示：消息只保存在本机，不会真正发给对方。' +
        (totalUnread > 0 ? ' 当前有 ' + totalUnread + ' 条未读。' : '') + '</p></div>' +
      '<div class="notice">这里没有广告位、没有推荐流、没有「拉人进群得奖励」。群聊是共建者商量事情的公共空间。</div>' +
      '<div class="list">' + (rows || '<p class="empty">还没有会话。</p>') + '</div>' +
      '</main>';
  }

  /* ---------- 聊天详情 ---------- */

  function renderChat() {
    var c = findChat(ui.id);
    if (!c) return '<main class="page"><p class="empty">会话不存在。</p></main>';
    var title = chatTitle(c);
    var msgs = c.messages.map(function (m) {
      var mine = m.from === 'me';
      var sender = '';
      if (!mine && c.type === 'group') {
        var p = findContact(m.from);
        sender = '<span class="sender">' + esc(p ? p.name : m.from) + '</span>';
      }
      var who = mine ? state.nickname : (findContact(m.from) ? findContact(m.from).name : m.from);
      return '<div class="msg ' + (mine ? 'msg-me' : 'msg-other') + '">' +
        avatar(who, 'sm') +
        '<div class="msg-body">' + sender +
          '<div class="bubble">' + esc(m.text) + '</div>' +
          '<time class="msg-time">' + esc(kit.fmtDate(m.at)) + '</time>' +
        '</div>' +
        '</div>';
    }).join('');

    var head = '<div class="chat-head">' +
      '<button class="back-btn" data-action="nav" data-page="chats">← 消息</button>' +
      '<div class="chat-title"><b>' + esc(title) + '</b>' +
        (c.type === 'group' ? '<span class="muted small">群聊 · ' + memberCount(c) + ' 人</span>' : '<span class="muted small">' + esc((findContact(c.peer) || {}).note || '') + '</span>') +
      '</div>' +
      (c.type === 'direct' && isFriend(c.peer) ? '<button class="btn btn-ghost btn-sm" data-action="open-profile" data-id="' + c.peer + '">主页</button>' : '') +
      '</div>';

    var notice = c.type === 'group' && c.notice
      ? '<div class="group-notice"><b>群公告</b><p>' + esc(c.notice) + '</p></div>'
      : '';

    return '<main class="page chat-page">' + head + notice +
      '<div class="msgs">' + (msgs || '<p class="empty">还没有消息，说第一句吧。</p>') + '</div>' +
      '<div class="composer">' +
        '<input id="msg-input" maxlength="200" placeholder="说点什么（仅本机演示）" autocomplete="off">' +
        '<button class="btn btn-primary btn-sm" data-action="send" data-id="' + c.id + '">发送</button>' +
      '</div>' +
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
    var myPosts = state.moments.filter(function (m) { return m.author === state.nickname; });
    var myPostsHtml = myPosts.map(function (m) {
      return '<div class="mini-post"><p>' + esc(m.text) + '</p><span class="muted small">' + esc(kit.fmtDate(m.at)) + ' · ♥ ' + m.likes.length + ' · 评论 ' + m.comments.length + '</span></div>';
    }).join('') || '<p class="empty">你还没有发布过动态。</p>';
    var contribHtml = state.contrib.map(function (c) {
      return '<div class="mini-row"><span>' + esc(c.text) + '</span><em>+' + c.delta + ' · ' + esc(kit.fmtDate(c.at)) + '</em></div>';
    }).join('') || '<p class="empty">发消息、发布动态、评论后会在这里留下记录。</p>';
    var groupCount = state.chats.filter(function (c) { return c.type === 'group'; }).length;

    return '<main class="page">' +
      '<div class="page-head"><h1>我</h1><p>贡献分是参与记录，不是金额、不可交易、不承诺收益。</p></div>' +
      '<section class="card block profile-card">' +
        avatar(state.nickname, 'lg') +
        '<h1>' + esc(state.nickname) + '</h1>' +
        '<p class="muted small">昵称可改，不要求真实姓名；原型不收集手机号与通讯录。</p>' +
        '<div class="profile-actions"><button class="btn btn-ghost btn-sm" data-action="edit-nick">修改昵称</button></div>' +
        '<div class="stats">' +
          '<div><b>' + state.contacts.length + '</b><span>好友</span></div>' +
          '<div><b>' + groupCount + '</b><span>群聊</span></div>' +
          '<div><b>' + state.score + '</b><span>贡献分（预演）</span></div>' +
        '</div>' +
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
          '<li>单聊与群聊：和共建者商量事情，群公告置顶；</li>' +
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
        '<p class="muted">当前是纯前端演示：没有服务端、没有推送，所有联系人、群聊与动态都是虚构种子数据，你发送的消息只保存在本机，不会真正送达。正式版本需要账号体系、实名与内容治理等合规评估后才能讨论。</p></section>' +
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
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'open-chat') {
      var c = findChat(id);
      if (!c) return;
      c.unread = 0;
      save();
      ui.page = 'chat';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'send') {
      sendMessage(id);
      return;
    }
    if (action === 'open-profile') {
      ui.page = 'profile';
      ui.id = id;
      render();
      window.scrollTo && window.scrollTo(0, 0);
      return;
    }
    if (action === 'start-chat') {
      startDirectChat(id);
      return;
    }
    if (action === 'accept') {
      acceptPending(id);
      return;
    }
    if (action === 'add-friend') {
      addFriend(id);
      return;
    }
    if (action === 'like') {
      toggleLike(id);
      return;
    }
    if (action === 'comment-moment') {
      commentMoment(id);
      return;
    }
    if (action === 'post-moment') {
      postMoment();
      return;
    }
    if (action === 'edit-nick') {
      var name = window.prompt ? window.prompt('修改昵称（不要求真实姓名）', state.nickname) : null;
      if (name && name.trim()) {
        var old = state.nickname;
        var next = name.trim().slice(0, 16);
        state.nickname = next;
        state.moments.forEach(function (m) {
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
      kit.toast('已重置为演示数据');
      render();
    }
  }

  function sendMessage(chatId) {
    var c = findChat(chatId);
    if (!c) return;
    var input = document.getElementById('msg-input');
    var text = input ? String(input.value || '').trim() : '';
    if (!text) { kit.toast('写点什么再发送'); return; }
    c.messages.push({ id: c.id + '-u' + Date.now(), from: 'me', text: text.slice(0, 200), at: Date.now() });
    c.updatedAt = Date.now();
    c.unread = 0;
    addContrib('在「' + chatTitle(c) + '」发言', 1);
    save();
    kit.toast('已发送（仅本机演示，贡献 +1 预演）');
    render();
  }

  function startDirectChat(contactId) {
    if (!findContact(contactId)) return;
    var found = null;
    for (var i = 0; i < state.chats.length; i++) {
      if (state.chats[i].type === 'direct' && state.chats[i].peer === contactId) { found = state.chats[i]; break; }
    }
    if (!found) {
      found = {
        id: 'u-' + contactId + '-' + Date.now(),
        type: 'direct',
        peer: contactId,
        name: null,
        members: [],
        notice: '',
        unread: 0,
        updatedAt: Date.now(),
        messages: []
      };
      state.chats.push(found);
      save();
    }
    found.unread = 0;
    save();
    ui.page = 'chat';
    ui.id = found.id;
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
    var root = document.getElementById('app');
    root.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-action]') : null;
      if (!el) return;
      handleAction(el.getAttribute('data-action'), el);
    });
    render();
  }

  if (typeof document !== 'undefined') init();
})();
