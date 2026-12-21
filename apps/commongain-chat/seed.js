/* 共盈沟通演示种子数据（纯数据，无逻辑）
 * 联系人 id 与消息 from 字段对应；from === 'me' 表示当前用户自己。
 * minutesAgo 由 app.js 转成时间戳；likes 存点赞者昵称。
 */
(function (root) {
  'use strict';
  root.CG_CHAT_SEED = {
    contacts: [
      { id: 'ahe', name: '阿禾', note: '共盈生活共建者', tag: '邻里' },
      { id: 'linjian', name: '林间', note: '议事维护者', tag: '治理' },
      { id: 'shitou', name: '石头', note: '社区志愿者', tag: '邻里' },
      { id: 'xiaoman', name: '小满', note: '体验分享者', tag: '体验' },
      { id: 'axue', name: '阿雪', note: '手作摊主', tag: '小店' },
      { id: 'aqing', name: '阿青', note: '维护者', tag: '维护' }
    ],
    pending: [
      { id: 'xiaoyu', name: '小雨', reason: '在共盈生活看到你的体验分享，想加个好友' }
    ],
    suggested: [
      { id: 'afu', name: '阿福', note: '烧腊店老板', tag: '小店' },
      { id: 'azhen', name: '阿珍', note: '菜摊摊主', tag: '小店' },
      { id: 'xiaoyu', name: '小雨', note: '体验分享者', tag: '体验' }
    ],
    chats: [
      {
        id: 'c1',
        type: 'direct',
        peer: 'ahe',
        unread: 2,
        minutesAgo: 12,
        messages: [
          { from: 'ahe', text: '今天的菜摊体验我补充了一张价目表，你看看写得清不清楚。', minutesAgo: 95 },
          { from: 'me', text: '看到了，产地和价格都标出来了，我帮你点了有用。', minutesAgo: 80 },
          { from: 'ahe', text: '谢谢！周末有空一起去看看吗？', minutesAgo: 14 },
          { from: 'ahe', text: '阿珍说想听听大家对价目表的意见。', minutesAgo: 12 }
        ]
      },
      {
        id: 'c2',
        type: 'direct',
        peer: 'linjian',
        unread: 0,
        minutesAgo: 70,
        messages: [
          { from: 'me', text: '提案 p1 里「纠错理由至少 20 字」，我觉得可以再具体一点。', minutesAgo: 120 },
          { from: 'linjian', text: '我在共盈议事里补了一条讨论，你去看一眼。', minutesAgo: 70 }
        ]
      },
      {
        id: 'c3',
        type: 'group',
        name: '共盈生活·共建群',
        members: ['ahe', 'azhen', 'afu', 'xiaoman', 'axue'],
        notice: '本周主题：给身边小店补一张真实的价目表。不发广告，不刷好评，不替商家说话。',
        unread: 3,
        minutesAgo: 8,
        messages: [
          { from: 'xiaoman', text: '阿珍菜摊的价目表补好了，大家路过可以核对一下。', minutesAgo: 42 },
          { from: 'azhen', text: '谢谢小满！今天新到的青菜也标上了。', minutesAgo: 30 },
          { from: 'ahe', text: '周末谁有空一起去拍几张照片存档？', minutesAgo: 9 },
          { from: 'axue', text: '我可以带相机。', minutesAgo: 8 }
        ]
      },
      {
        id: 'c4',
        type: 'group',
        name: '议事讨论群',
        members: ['linjian', 'shitou', 'xiaoman'],
        notice: '讨论提案请就事论事，不攻击个人、企业或群体；正式表决在共盈议事里进行。',
        unread: 0,
        minutesAgo: 130,
        messages: [
          { from: 'shitou', text: '提醒一下：p3 只是意见征集，别把它当成能直接改分配参数。', minutesAgo: 150 },
          { from: 'linjian', text: '对，分配参数要先出公平性报告，再由正式组织依章程决定。', minutesAgo: 130 }
        ]
      }
    ],
    moments: [
      {
        id: 'm1',
        author: '阿禾',
        minutesAgo: 40,
        text: '阿珍菜摊把每样菜的产地和价格写在黑板上了，拍照存档，以后涨价也能说清楚。今天买了把青菜，3 块 5。',
        likes: ['linjian', 'xiaoman'],
        comments: [
          { author: '阿雪', text: '黑板字真好看，下次我也去拍一张。', minutesAgo: 20 }
        ]
      },
      {
        id: 'm2',
        author: '小满',
        minutesAgo: 180,
        text: '阿福烧腊今天例牌是烧鸭腿，价目表贴在门口。只记真实体验，不替商家写好评。',
        likes: ['ahe', 'shitou'],
        comments: []
      },
      {
        id: 'm3',
        author: '林间',
        minutesAgo: 320,
        text: '提案 p1 进入表决了：纠错理由至少 20 字，被纠错方可以公开回应。有想法的去共盈议事投一票。',
        likes: ['ahe', 'shitou', 'xiaoman'],
        comments: [
          { author: '石头', text: '已投赞成，理由字数建议保留。', minutesAgo: 260 }
        ]
      },
      {
        id: 'm4',
        author: '阿雪',
        minutesAgo: 600,
        text: '手作摊这周做了新一批帆布袋，材料成本和工时都写在卡片上，不议价，但欢迎来聊怎么做。',
        likes: ['ahe'],
        comments: []
      }
    ]
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
