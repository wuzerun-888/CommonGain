/* 共盈生活 · 演示种子数据（纯数据，无逻辑；店铺与人物均为虚构） */
(function (root) {
  'use strict';
  root.CG_LIFE_SEED = {
    categories: ['全部', '菜市场', '早餐', '水果', '小餐馆', '生活服务', '烘焙'],
    shops: [
      {
        id: 's1', name: '阿珍菜摊', category: '菜市场', owner: '阿珍',
        desc: '清晨从城郊直送，青菜当天卖完；熟客可以前一天留话帮留菜。',
        address: '幸福里菜场 12 号摊', hours: '06:00–12:30',
        tags: ['当日现摘', '可帮留菜'], signature: '本地小青菜', color: '#4c9a6a'
      },
      {
        id: 's2', name: '老周豆浆铺', category: '早餐', owner: '老周',
        desc: '石磨豆浆、现炸油条，卖完收摊；咸甜豆浆都能现调。',
        address: '幸福里南门 3 号', hours: '05:30–10:00',
        tags: ['石磨', '现做'], signature: '咸豆浆', color: '#c98a3c'
      },
      {
        id: 's3', name: '小满鲜果', category: '水果', owner: '小满',
        desc: '只卖当季水果，可以先尝后买；不甜的整袋可换。',
        address: '幸福里步行街 8 号', hours: '08:00–21:30',
        tags: ['当季', '可试吃'], signature: '奉节脐橙', color: '#d9773f'
      },
      {
        id: 's4', name: '巷口面馆', category: '小餐馆', owner: '陈叔',
        desc: '手工碱水面，浇头每天现炒；中午翻台快，适合上班族。',
        address: '幸福里三巷口', hours: '10:30–20:30',
        tags: ['手工面', '分量足'], signature: '杂酱面', color: '#b5563c'
      },
      {
        id: 's5', name: '安心修鞋修包', category: '生活服务', owner: '李师傅',
        desc: '修鞋、换拉链、修包带，十年老手艺；简单修补可立等可取。',
        address: '幸福里菜场旁', hours: '09:00–18:30',
        tags: ['老手艺', '立等可取'], signature: '换鞋底', color: '#6c7f95'
      },
      {
        id: 's6', name: '麦香小铺', category: '烘焙', owner: '小鹿',
        desc: '每天下午三点出炉，低糖少油；配料表贴在柜台边。',
        address: '幸福里北门 5 号', hours: '14:00–20:00',
        tags: ['现烤', '低糖'], signature: '全麦吐司', color: '#b07a4f'
      },
      {
        id: 's7', name: '一碗豆花', category: '早餐', owner: '王姨',
        desc: '豆花现点现舀，咸甜都有，甜度可以按口味现调。',
        address: '幸福里菜场东门', hours: '06:30–11:00',
        tags: ['现点', '咸甜可选'], signature: '红糖豆花', color: '#c7a24a'
      },
      {
        id: 's8', name: '邻里裁缝铺', category: '生活服务', owner: '张姐',
        desc: '改裤脚、换拉链，半小时可取；改之前会先问你要不要保留原边。',
        address: '幸福里二巷 6 号', hours: '09:30–19:00',
        tags: ['快改', '价格透明'], signature: '改裤脚', color: '#8b6f9e'
      },
      {
        id: 's9', name: '阿福烧腊', category: '小餐馆', owner: '阿福',
        desc: '明炉现烧，下午四点出炉；可以拼双拼，切得厚。',
        address: '幸福里步行街 15 号', hours: '10:00–20:00',
        tags: ['明炉', '可双拼'], signature: '蜜汁叉烧', color: '#b35a3a'
      }
    ],
    experiences: [
      {
        id: 'e1', shopId: 's1', author: '林阿姨', hoursAgo: 3, baseUseful: 12, verified: true,
        tags: ['真实到店', '买菜'],
        text: '早上七点去的，小青菜还带着露水，阿珍帮我挑了一把嫩的，还教我怎么炒不发黄。价格和菜场里一样，没有因为是熟客就抬价。'
      },
      {
        id: 'e2', shopId: 's2', author: '阿哲', hoursAgo: 8, baseUseful: 9, verified: true,
        tags: ['真实到店', '早餐'],
        text: '咸豆浆很浓，油条是现炸的，七点半去排了五分钟。老板记得我少放辣，第二次去直接说了。'
      },
      {
        id: 'e3', shopId: 's3', author: '小鹿', hoursAgo: 26, baseUseful: 15, verified: true,
        tags: ['真实购买', '水果'],
        text: '买了脐橙，小满让我先尝一瓣，不甜的那袋她主动换了。回家切开确实水分足，比超市便宜一点。'
      },
      {
        id: 'e4', shopId: 's4', author: '老K', hoursAgo: 30, baseUseful: 7, verified: true,
        tags: ['真实到店', '午餐'],
        text: '杂酱面分量很足，浇头是现炒的，不是预制。中午人多但翻台快，适合上班族。'
      },
      {
        id: 'e5', shopId: 's5', author: '陈姐', hoursAgo: 50, baseUseful: 11, verified: true,
        tags: ['真实到店', '修补'],
        text: '鞋底开胶，李师傅十分钟补好，收了 15 元，还顺手把鞋带换了。老手艺确实稳。'
      },
      {
        id: 'e6', shopId: 's6', author: '阿May', hoursAgo: 54, baseUseful: 6, verified: true,
        tags: ['真实购买', '烘焙'],
        text: '下午三点半去正好出炉，全麦吐司不甜，配料表干净。去晚了只剩两袋，想买可以早点去。'
      },
      {
        id: 'e7', shopId: 's7', author: '大熊', hoursAgo: 72, baseUseful: 5, verified: true,
        tags: ['真实到店', '早餐'],
        text: '红糖豆花是现舀的，姜味不重。甜度可以跟王姨说少一点，她会现调。'
      },
      {
        id: 'e8', shopId: 's8', author: '小林', hoursAgo: 80, baseUseful: 8, verified: true,
        tags: ['真实到店', '改衣'],
        text: '裤脚改短，半小时取，针脚很整齐。张姐会先问你要不要保留原边。'
      },
      {
        id: 'e9', shopId: 's9', author: '阿文', hoursAgo: 96, baseUseful: 10, verified: true,
        tags: ['真实到店', '晚餐'],
        text: '蜜汁叉烧下午四点出炉，皮脆。双拼可以选烧肉，老板切得厚。'
      },
      {
        id: 'e10', shopId: 's1', author: '何叔', hoursAgo: 110, baseUseful: 4, verified: true,
        tags: ['真实到店', '提醒'],
        text: '周末去晚了，青菜基本卖完。想买可以前一天在摊位上留个话，阿珍会帮你留。'
      }
    ],
    quickTags: ['值得再去', '价格实在', '老板热心', '分量足', '需要排队']
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
