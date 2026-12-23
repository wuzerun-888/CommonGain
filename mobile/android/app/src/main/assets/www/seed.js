/* 统一 APP 聚合种子数据（由四个场景原型的 seed.js 汇总生成，字段结构完全一致）
 * 生成时机：四个场景种子变更后重新汇总，保证统一 APP 与场景原型看到的是同一套虚构演示数据。
 * 场景原型的 seed.js 仍是各自的数据源；本文件仅做聚合，不放逻辑。
 */
(function (root) {
  'use strict';
  root.CG_APP_SEED = {
    life: {
      "categories": [
        "全部",
        "菜市场",
        "早餐",
        "水果",
        "小餐馆",
        "生活服务",
        "烘焙"
      ],
      "shops": [
        {
          "id": "s1",
          "name": "阿珍菜摊",
          "category": "菜市场",
          "owner": "阿珍",
          "desc": "清晨从城郊直送，青菜当天卖完；熟客可以前一天留话帮留菜。",
          "address": "幸福里菜场 12 号摊",
          "hours": "06:00–12:30",
          "tags": [
            "当日现摘",
            "可帮留菜"
          ],
          "signature": "本地小青菜",
          "color": "#4c9a6a"
        },
        {
          "id": "s2",
          "name": "老周豆浆铺",
          "category": "早餐",
          "owner": "老周",
          "desc": "石磨豆浆、现炸油条，卖完收摊；咸甜豆浆都能现调。",
          "address": "幸福里南门 3 号",
          "hours": "05:30–10:00",
          "tags": [
            "石磨",
            "现做"
          ],
          "signature": "咸豆浆",
          "color": "#c98a3c"
        },
        {
          "id": "s3",
          "name": "小满鲜果",
          "category": "水果",
          "owner": "小满",
          "desc": "只卖当季水果，可以先尝后买；不甜的整袋可换。",
          "address": "幸福里步行街 8 号",
          "hours": "08:00–21:30",
          "tags": [
            "当季",
            "可试吃"
          ],
          "signature": "奉节脐橙",
          "color": "#d9773f"
        },
        {
          "id": "s4",
          "name": "巷口面馆",
          "category": "小餐馆",
          "owner": "陈叔",
          "desc": "手工碱水面，浇头每天现炒；中午翻台快，适合上班族。",
          "address": "幸福里三巷口",
          "hours": "10:30–20:30",
          "tags": [
            "手工面",
            "分量足"
          ],
          "signature": "杂酱面",
          "color": "#b5563c"
        },
        {
          "id": "s5",
          "name": "安心修鞋修包",
          "category": "生活服务",
          "owner": "李师傅",
          "desc": "修鞋、换拉链、修包带，十年老手艺；简单修补可立等可取。",
          "address": "幸福里菜场旁",
          "hours": "09:00–18:30",
          "tags": [
            "老手艺",
            "立等可取"
          ],
          "signature": "换鞋底",
          "color": "#6c7f95"
        },
        {
          "id": "s6",
          "name": "麦香小铺",
          "category": "烘焙",
          "owner": "小鹿",
          "desc": "每天下午三点出炉，低糖少油；配料表贴在柜台边。",
          "address": "幸福里北门 5 号",
          "hours": "14:00–20:00",
          "tags": [
            "现烤",
            "低糖"
          ],
          "signature": "全麦吐司",
          "color": "#b07a4f"
        },
        {
          "id": "s7",
          "name": "一碗豆花",
          "category": "早餐",
          "owner": "王姨",
          "desc": "豆花现点现舀，咸甜都有，甜度可以按口味现调。",
          "address": "幸福里菜场东门",
          "hours": "06:30–11:00",
          "tags": [
            "现点",
            "咸甜可选"
          ],
          "signature": "红糖豆花",
          "color": "#c7a24a"
        },
        {
          "id": "s8",
          "name": "邻里裁缝铺",
          "category": "生活服务",
          "owner": "张姐",
          "desc": "改裤脚、换拉链，半小时可取；改之前会先问你要不要保留原边。",
          "address": "幸福里二巷 6 号",
          "hours": "09:30–19:00",
          "tags": [
            "快改",
            "价格透明"
          ],
          "signature": "改裤脚",
          "color": "#8b6f9e"
        },
        {
          "id": "s9",
          "name": "阿福烧腊",
          "category": "小餐馆",
          "owner": "阿福",
          "desc": "明炉现烧，下午四点出炉；可以拼双拼，切得厚。",
          "address": "幸福里步行街 15 号",
          "hours": "10:00–20:00",
          "tags": [
            "明炉",
            "可双拼"
          ],
          "signature": "蜜汁叉烧",
          "color": "#b35a3a"
        }
      ],
      "experiences": [
        {
          "id": "e1",
          "shopId": "s1",
          "author": "林阿姨",
          "hoursAgo": 3,
          "baseUseful": 12,
          "verified": true,
          "tags": [
            "真实到店",
            "买菜"
          ],
          "text": "早上七点去的，小青菜还带着露水，阿珍帮我挑了一把嫩的，还教我怎么炒不发黄。价格和菜场里一样，没有因为是熟客就抬价。"
        },
        {
          "id": "e2",
          "shopId": "s2",
          "author": "阿哲",
          "hoursAgo": 8,
          "baseUseful": 9,
          "verified": true,
          "tags": [
            "真实到店",
            "早餐"
          ],
          "text": "咸豆浆很浓，油条是现炸的，七点半去排了五分钟。老板记得我少放辣，第二次去直接说了。"
        },
        {
          "id": "e3",
          "shopId": "s3",
          "author": "小鹿",
          "hoursAgo": 26,
          "baseUseful": 15,
          "verified": true,
          "tags": [
            "真实购买",
            "水果"
          ],
          "text": "买了脐橙，小满让我先尝一瓣，不甜的那袋她主动换了。回家切开确实水分足，比超市便宜一点。"
        },
        {
          "id": "e4",
          "shopId": "s4",
          "author": "老K",
          "hoursAgo": 30,
          "baseUseful": 7,
          "verified": true,
          "tags": [
            "真实到店",
            "午餐"
          ],
          "text": "杂酱面分量很足，浇头是现炒的，不是预制。中午人多但翻台快，适合上班族。"
        },
        {
          "id": "e5",
          "shopId": "s5",
          "author": "陈姐",
          "hoursAgo": 50,
          "baseUseful": 11,
          "verified": true,
          "tags": [
            "真实到店",
            "修补"
          ],
          "text": "鞋底开胶，李师傅十分钟补好，收了 15 元，还顺手把鞋带换了。老手艺确实稳。"
        },
        {
          "id": "e6",
          "shopId": "s6",
          "author": "阿May",
          "hoursAgo": 54,
          "baseUseful": 6,
          "verified": true,
          "tags": [
            "真实购买",
            "烘焙"
          ],
          "text": "下午三点半去正好出炉，全麦吐司不甜，配料表干净。去晚了只剩两袋，想买可以早点去。"
        },
        {
          "id": "e7",
          "shopId": "s7",
          "author": "大熊",
          "hoursAgo": 72,
          "baseUseful": 5,
          "verified": true,
          "tags": [
            "真实到店",
            "早餐"
          ],
          "text": "红糖豆花是现舀的，姜味不重。甜度可以跟王姨说少一点，她会现调。"
        },
        {
          "id": "e8",
          "shopId": "s8",
          "author": "小林",
          "hoursAgo": 80,
          "baseUseful": 8,
          "verified": true,
          "tags": [
            "真实到店",
            "改衣"
          ],
          "text": "裤脚改短，半小时取，针脚很整齐。张姐会先问你要不要保留原边。"
        },
        {
          "id": "e9",
          "shopId": "s9",
          "author": "阿文",
          "hoursAgo": 96,
          "baseUseful": 10,
          "verified": true,
          "tags": [
            "真实到店",
            "晚餐"
          ],
          "text": "蜜汁叉烧下午四点出炉，皮脆。双拼可以选烧肉，老板切得厚。"
        },
        {
          "id": "e10",
          "shopId": "s1",
          "author": "何叔",
          "hoursAgo": 110,
          "baseUseful": 4,
          "verified": true,
          "tags": [
            "真实到店",
            "提醒"
          ],
          "text": "周末去晚了，青菜基本卖完。想买可以前一天在摊位上留个话，阿珍会帮你留。"
        }
      ],
      "quickTags": [
        "值得再去",
        "价格实在",
        "老板热心",
        "分量足",
        "需要排队"
      ]
    },
    chat: {
      "contacts": [
        {
          "id": "ahe",
          "name": "阿禾",
          "note": "共盈生活共建者",
          "tag": "邻里"
        },
        {
          "id": "linjian",
          "name": "林间",
          "note": "议事维护者",
          "tag": "治理"
        },
        {
          "id": "shitou",
          "name": "石头",
          "note": "社区志愿者",
          "tag": "邻里"
        },
        {
          "id": "xiaoman",
          "name": "小满",
          "note": "体验分享者",
          "tag": "体验"
        },
        {
          "id": "axue",
          "name": "阿雪",
          "note": "手作摊主",
          "tag": "小店"
        },
        {
          "id": "aqing",
          "name": "阿青",
          "note": "维护者",
          "tag": "维护"
        }
      ],
      "pending": [
        {
          "id": "xiaoyu",
          "name": "小雨",
          "reason": "在共盈生活看到你的体验分享，想加个好友"
        }
      ],
      "suggested": [
        {
          "id": "afu",
          "name": "阿福",
          "note": "烧腊店老板",
          "tag": "小店"
        },
        {
          "id": "azhen",
          "name": "阿珍",
          "note": "菜摊摊主",
          "tag": "小店"
        },
        {
          "id": "xiaoyu",
          "name": "小雨",
          "note": "体验分享者",
          "tag": "体验"
        }
      ],
      "chats": [
        {
          "id": "c1",
          "type": "direct",
          "peer": "ahe",
          "unread": 2,
          "minutesAgo": 12,
          "messages": [
            {
              "from": "ahe",
              "text": "今天的菜摊体验我补充了一张价目表，你看看写得清不清楚。",
              "minutesAgo": 95
            },
            {
              "from": "me",
              "text": "看到了，产地和价格都标出来了，我帮你点了有用。",
              "minutesAgo": 80
            },
            {
              "from": "ahe",
              "text": "谢谢！周末有空一起去看看吗？",
              "minutesAgo": 14
            },
            {
              "from": "ahe",
              "text": "阿珍说想听听大家对价目表的意见。",
              "minutesAgo": 12
            }
          ]
        },
        {
          "id": "c2",
          "type": "direct",
          "peer": "linjian",
          "unread": 0,
          "minutesAgo": 70,
          "messages": [
            {
              "from": "me",
              "text": "提案 p1 里「纠错理由至少 20 字」，我觉得可以再具体一点。",
              "minutesAgo": 120
            },
            {
              "from": "linjian",
              "text": "我在共盈议事里补了一条讨论，你去看一眼。",
              "minutesAgo": 70
            }
          ]
        },
        {
          "id": "c3",
          "type": "group",
          "name": "共盈生活·共建群",
          "members": [
            "ahe",
            "azhen",
            "afu",
            "xiaoman",
            "axue"
          ],
          "notice": "本周主题：给身边小店补一张真实的价目表。不发广告，不刷好评，不替商家说话。",
          "unread": 3,
          "minutesAgo": 8,
          "messages": [
            {
              "from": "xiaoman",
              "text": "阿珍菜摊的价目表补好了，大家路过可以核对一下。",
              "minutesAgo": 42
            },
            {
              "from": "azhen",
              "text": "谢谢小满！今天新到的青菜也标上了。",
              "minutesAgo": 30
            },
            {
              "from": "ahe",
              "text": "周末谁有空一起去拍几张照片存档？",
              "minutesAgo": 9
            },
            {
              "from": "axue",
              "text": "我可以带相机。",
              "minutesAgo": 8
            }
          ]
        },
        {
          "id": "c4",
          "type": "group",
          "name": "议事讨论群",
          "members": [
            "linjian",
            "shitou",
            "xiaoman"
          ],
          "notice": "讨论提案请就事论事，不攻击个人、企业或群体；正式表决在共盈议事里进行。",
          "unread": 0,
          "minutesAgo": 130,
          "messages": [
            {
              "from": "shitou",
              "text": "提醒一下：p3 只是意见征集，别把它当成能直接改分配参数。",
              "minutesAgo": 150
            },
            {
              "from": "linjian",
              "text": "对，分配参数要先出公平性报告，再由正式组织依章程决定。",
              "minutesAgo": 130
            }
          ]
        }
      ],
      "moments": [
        {
          "id": "m1",
          "author": "阿禾",
          "minutesAgo": 40,
          "text": "阿珍菜摊把每样菜的产地和价格写在黑板上了，拍照存档，以后涨价也能说清楚。今天买了把青菜，3 块 5。",
          "likes": [
            "linjian",
            "xiaoman"
          ],
          "comments": [
            {
              "author": "阿雪",
              "text": "黑板字真好看，下次我也去拍一张。",
              "minutesAgo": 20
            }
          ]
        },
        {
          "id": "m2",
          "author": "小满",
          "minutesAgo": 180,
          "text": "阿福烧腊今天例牌是烧鸭腿，价目表贴在门口。只记真实体验，不替商家写好评。",
          "likes": [
            "ahe",
            "shitou"
          ],
          "comments": []
        },
        {
          "id": "m3",
          "author": "林间",
          "minutesAgo": 320,
          "text": "提案 p1 进入表决了：纠错理由至少 20 字，被纠错方可以公开回应。有想法的去共盈议事投一票。",
          "likes": [
            "ahe",
            "shitou",
            "xiaoman"
          ],
          "comments": [
            {
              "author": "石头",
              "text": "已投赞成，理由字数建议保留。",
              "minutesAgo": 260
            }
          ]
        },
        {
          "id": "m4",
          "author": "阿雪",
          "minutesAgo": 600,
          "text": "手作摊这周做了新一批帆布袋，材料成本和工时都写在卡片上，不议价，但欢迎来聊怎么做。",
          "likes": [
            "ahe"
          ],
          "comments": []
        }
      ]
    },
    council: {
      "activeParticipants": 24,
      "proposals": [
        {
          "id": "p1",
          "title": "在共盈生活里增加「体验纠错」公开记录",
          "category": "product",
          "kind": "mixed",
          "author": "阿禾",
          "createdAtDaysAgo": 6,
          "deadlineDaysFromNow": 2,
          "phase": "vote",
          "votes": {
            "for": 9,
            "against": 3,
            "abstain": 2
          },
          "outcome": null,
          "problem": "现在只能对一条体验点「有用」，遇到夸大或过时的信息，只能私下提醒，别人看不到纠错过程。",
          "solution": "方案 A：每条体验下增加「纠错」入口，纠错理由公开，原作者可回应；方案 B：只做私信提醒，不公开。倾向方案 A，先在一个社区试运行。",
          "risk": "可能出现恶意纠错或商家施压。对策：纠错需给出具体理由，被纠错方可申诉，处理结果公开摘要。",
          "review": "试运行 30 天后看三项：纠错数量、被采纳比例、是否有商家施压投诉。",
          "metric": "试运行 30 天：纠错数量、被采纳比例、商家施压投诉数；每条纠错理由与处理结果公开，可按公开记录复算。",
          "scope": "发布体验的共建者与商家；替代选项：仅私信提醒（方案 B）或公开纠错（方案 A）。",
          "rollback": "出现两起以上核实无误的恶意纠错或商家施压投诉，立即暂停并回滚为仅私信提醒。",
          "trialDays": 30,
          "forecasts": [
            {
              "actor": "林间",
              "claim": "纠错入口上线 30 天内，被采纳比例不会高于 40%（按公开处理记录可复算）",
              "daysAgo": 2
            }
          ],
          "minorityOpinions": [
            {
              "id": "p1-o1",
              "author": "石头",
              "text": "公开纠错可能被用来打压说真话的体验者，建议先只对勾选「真实到店」的体验开放纠错。",
              "endorses": [
                "石头"
              ],
              "daysAgo": 3
            }
          ]
        },
        {
          "id": "p2",
          "title": "明确维护者任期与复核规则（公约修订）",
          "category": "rule",
          "kind": "value",
          "author": "林间",
          "createdAtDaysAgo": 9,
          "deadlineDaysFromNow": 4,
          "phase": "vote",
          "votes": {
            "for": 5,
            "against": 2,
            "abstain": 1
          },
          "outcome": null,
          "problem": "公约写了维护者任期 6 个月、可连任，但没有写届满后如何复核、逾期不回应怎么办。",
          "solution": "补充两条：任期届满须公开复盘一次，不自动连任；维护者对提案逾期 7 天不回应，提案人可申请另一位维护者接手。",
          "risk": "增加维护者负担。对策：复盘模板化，只填三栏（做了什么、没做什么、下阶段）。",
          "review": "生效后 60 天复盘一次，看是否有提案因无人回应而停滞。",
          "scope": "全体实名参与者与维护者；替代选项：维持现状 / 任期届满公开复盘不自动连任 / 逾期 14 天由他人接手。",
          "rollback": "生效后 60 天内出现两起以上因无人回应导致提案停滞，即回滚为原规则。",
          "trialDays": 60,
          "minorityOpinions": [
            {
              "id": "p2-o1",
              "author": "石头",
              "text": "「逾期 7 天不回应就换人」容易把正常休假当成失职，建议放宽到 14 天并允许公开说明。",
              "endorses": [
                "石头",
                "小满",
                "阿禾"
              ],
              "daysAgo": 3
            }
          ]
        },
        {
          "id": "p3",
          "title": "关于保底计提比例的意见征集（非决议）",
          "category": "params",
          "kind": "value",
          "author": "石头",
          "createdAtDaysAgo": 4,
          "deadlineDaysFromNow": 5,
          "phase": "vote",
          "votes": {
            "for": 4,
            "against": 6,
            "abstain": 3
          },
          "outcome": null,
          "problem": "有共建者提出，早期可分配收入较少时，30% 的计提是否偏高，想听听大家的意见。",
          "solution": "本提案只做意见征集，不形成任何决定。分配参数的调整须先出公平性报告，经公开讨论并由正式组织依章程决定。",
          "risk": "容易被误解为「投票就能改分配参数」。页面会明确标注：意见征集，不构成决议。",
          "review": "意见汇总后公开，供后续公平性报告参考。",
          "scope": "全体参与者（涉及参与者分账池计提比例）；替代选项：维持 30% / 早期阶梯计提；本提案仅意见征集，不形成决议。"
        },
        {
          "id": "p4",
          "title": "共盈议事是否开放匿名提案？",
          "category": "product",
          "kind": "mixed",
          "author": "小满",
          "createdAtDaysAgo": 2,
          "deadlineDaysFromNow": 5,
          "phase": "discuss",
          "votes": {
            "for": 0,
            "against": 0,
            "abstain": 0
          },
          "outcome": null,
          "problem": "有些议题大家愿意讨论但不想署名，担心被贴标签。",
          "solution": "方案 A：允许匿名发起，但表决仍按账号一人一票；方案 B：只允许匿名讨论，不允许匿名提案。",
          "risk": "匿名可能被用来刷提案或攻击他人。对策：匿名提案同样受讨论秩序约束，违规照常处置。",
          "review": "讨论满 7 天再决定是否进入表决。",
          "metric": "匿名提案占比、被认定滥用（刷提案或人身攻击）的比例；讨论满 7 天后按公开提案记录统计。",
          "scope": "提案人与被讨论对象；替代选项：允许匿名提案 / 仅允许匿名讨论不匿名提案 / 维持实名。",
          "rollback": "出现匿名提案用于攻击他人且无法处置时，立即回滚为实名提案。",
          "trialDays": 30,
          "minorityOpinions": [
            {
              "id": "p4-o1",
              "author": "阿禾",
              "text": "匿名提案容易被用来刷提案或攻击他人，建议先只开放匿名讨论，提案仍然实名。",
              "endorses": [
                "阿禾",
                "石头"
              ],
              "daysAgo": 1
            }
          ]
        },
        {
          "id": "p5",
          "title": "统一场景 App 的本地存储前缀",
          "category": "tech",
          "kind": "fact",
          "author": "维护者 · 阿青",
          "createdAtDaysAgo": 1,
          "deadlineDaysFromNow": 6,
          "phase": "discuss",
          "votes": {
            "for": 0,
            "against": 0,
            "abstain": 0
          },
          "outcome": null,
          "problem": "不同场景 App 的 localStorage 键名容易撞车，测试也不好写。",
          "solution": "统一为 cg_<短名>_ 前缀，例如 cg_life_、cg_council_；由模板和校验脚本共同约束。",
          "risk": "改动会触及已有拷贝，需要一次性同步。属可逆技术选择，由维护者评审决定。",
          "review": "合并后跑一遍场景校验与烟雾测试即可。",
          "metric": "改完后运行场景校验与测试全部通过、各 App 的 localStorage 键名无冲突；可用 grep 前缀复算。",
          "rollback": "任一场景数据丢失或校验失败，即回退到旧前缀。"
        },
        {
          "id": "p6",
          "title": "首页只展示「真实到店或购买」的体验",
          "category": "product",
          "kind": "mixed",
          "author": "阿禾",
          "createdAtDaysAgo": 20,
          "deadlineDaysFromNow": -8,
          "phase": "closed",
          "votes": {
            "for": 12,
            "against": 2,
            "abstain": 1
          },
          "outcome": "passed",
          "problem": "没有真实消费的体验容易变成云评测，参考价值低。",
          "solution": "发布体验须勾选真实到店或购买承诺，未勾选的仅进入草稿，不公开展示。",
          "risk": "可能挡住一部分善意分享。对策：保留「到店见闻」单独标签，与「购买体验」区分展示。",
          "review": "已运行 20 天，体验质量反馈良好，继续观察。",
          "metric": "首页展示体验中勾选真实到店或购买承诺的比例、有效体验数量与可信度反馈；按公开体验记录统计。",
          "rollback": "30 天内有效体验数量下降超过一半，或核实两起以上虚假承诺，即回滚为原展示规则。",
          "trialDays": 30,
          "trialEndsAfterDays": 22,
          "sunset": true,
          "forecasts": [
            {
              "actor": "阿禾",
              "claim": "真实承诺上线后 30 天内，有效体验数量下降不会超过三成",
              "daysAgo": 9
            }
          ]
        },
        {
          "id": "p7",
          "title": "给每条提案增加「撤回」按钮",
          "category": "product",
          "kind": "mixed",
          "author": "小满",
          "createdAtDaysAgo": 15,
          "deadlineDaysFromNow": -5,
          "phase": "closed",
          "votes": {
            "for": 2,
            "against": 8,
            "abstain": 2
          },
          "outcome": "not_passed",
          "problem": "提案人有时想撤回自己的提案。",
          "solution": "在提案详情页增加撤回按钮，撤回后保留记录但不再展示在列表。",
          "risk": "撤回可能被用来回避讨论记录。对策：撤回保留公开记录，只标记状态。",
          "review": "未获通过，提案人可修订后重新提交。",
          "metric": "撤回后保留公开记录的比例、恶意撤回投诉数；按提案历史记录统计。",
          "scope": "提案人与参与讨论者；替代选项：不设撤回 / 保留记录的标记撤回。",
          "rollback": "如出现利用撤回逃避讨论记录，立即取消撤回入口。",
          "trialDays": 30
        }
      ],
      "comments": {
        "p1": [
          {
            "author": "林间",
            "text": "支持方案 A，但纠错理由建议必填至少 20 字，避免一句话乱标。",
            "daysAgo": 3
          },
          {
            "author": "阿禾",
            "text": "同意，另外可以给被纠错方一次公开回应的机会。",
            "daysAgo": 2
          }
        ],
        "p2": [
          {
            "author": "石头",
            "text": "复盘模板化是对的，不然维护者真的没时间写长文。",
            "daysAgo": 5
          }
        ],
        "p3": [
          {
            "author": "林间",
            "text": "提醒一下：这类议题只能收集意见，不能靠投票改参数。",
            "daysAgo": 3
          },
          {
            "author": "石头",
            "text": "同意，页面已经写清楚了，我只是想先听听大家怎么想。",
            "daysAgo": 2
          }
        ],
        "p4": [
          {
            "author": "阿禾",
            "text": "倾向方案 B，匿名讨论可以，提案还是署名吧，方便跟进。",
            "daysAgo": 1
          }
        ],
        "p5": [],
        "p6": [
          {
            "author": "小满",
            "text": "已经执行了，首页现在只展示勾选了承诺的体验。",
            "daysAgo": 9
          }
        ],
        "p7": []
      }
    },
    ledger: {
      "defaultGross": 50000,
      "members": [
        {
          "id": "azhen",
          "name": "阿珍",
          "role": "菜摊摊主 · 交易贡献"
        },
        {
          "id": "afu",
          "name": "阿福",
          "role": "烧腊店主 · 关系贡献"
        },
        {
          "id": "linjian",
          "name": "林间",
          "role": "规则研究 · 治理贡献"
        },
        {
          "id": "xiaoman",
          "name": "小满",
          "role": "内容与提案 · 内容贡献"
        },
        {
          "id": "shitou",
          "name": "石头",
          "role": "数据授权与复核 · 数据贡献"
        },
        {
          "id": "ahe",
          "name": "阿禾",
          "role": "社区运营 · 运营与内容贡献"
        },
        {
          "id": "aqing",
          "name": "阿青",
          "role": "维护者 · 治理贡献"
        },
        {
          "id": "zhoushu",
          "name": "周叔",
          "role": "老顾客 · 交易贡献"
        },
        {
          "id": "m9",
          "name": "阿梅",
          "role": "共建者 · 交易贡献"
        },
        {
          "id": "m10",
          "name": "阿强",
          "role": "共建者 · 内容贡献"
        },
        {
          "id": "m11",
          "name": "老陈",
          "role": "共建者 · 数据贡献"
        },
        {
          "id": "m12",
          "name": "小周",
          "role": "共建者 · 关系贡献"
        },
        {
          "id": "m13",
          "name": "阿芳",
          "role": "共建者 · 治理贡献"
        },
        {
          "id": "m14",
          "name": "大刘",
          "role": "共建者 · 验证贡献"
        },
        {
          "id": "m15",
          "name": "阿杰",
          "role": "共建者 · 运营贡献"
        },
        {
          "id": "m16",
          "name": "阿丽",
          "role": "共建者 · 时间贡献"
        },
        {
          "id": "m17",
          "name": "老吴",
          "role": "共建者 · 交易贡献"
        },
        {
          "id": "m18",
          "name": "小徐",
          "role": "共建者 · 内容贡献"
        },
        {
          "id": "m19",
          "name": "阿敏",
          "role": "共建者 · 数据贡献"
        },
        {
          "id": "m20",
          "name": "阿涛",
          "role": "共建者 · 关系贡献"
        },
        {
          "id": "m21",
          "name": "阿静",
          "role": "共建者 · 治理贡献"
        },
        {
          "id": "m22",
          "name": "老赵",
          "role": "共建者 · 验证贡献"
        },
        {
          "id": "m23",
          "name": "小何",
          "role": "共建者 · 运营贡献"
        },
        {
          "id": "m24",
          "name": "阿玲",
          "role": "共建者 · 时间贡献"
        },
        {
          "id": "m25",
          "name": "阿勇",
          "role": "共建者 · 交易贡献"
        },
        {
          "id": "m26",
          "name": "阿霞",
          "role": "共建者 · 内容贡献"
        },
        {
          "id": "m27",
          "name": "老孙",
          "role": "共建者 · 数据贡献"
        },
        {
          "id": "m28",
          "name": "小郑",
          "role": "共建者 · 关系贡献"
        },
        {
          "id": "m29",
          "name": "阿伟",
          "role": "共建者 · 治理贡献"
        },
        {
          "id": "m30",
          "name": "阿婷",
          "role": "共建者 · 验证贡献"
        },
        {
          "id": "m31",
          "name": "阿军",
          "role": "共建者 · 运营贡献"
        },
        {
          "id": "m32",
          "name": "阿燕",
          "role": "共建者 · 时间贡献"
        },
        {
          "id": "m33",
          "name": "老李",
          "role": "共建者 · 交易贡献"
        },
        {
          "id": "m34",
          "name": "小冯",
          "role": "共建者 · 内容贡献"
        },
        {
          "id": "m35",
          "name": "阿明",
          "role": "共建者 · 数据贡献"
        },
        {
          "id": "m36",
          "name": "阿雪",
          "role": "共建者 · 关系贡献"
        }
      ],
      "contributions": [
        {
          "id": "azhen",
          "type": "trade",
          "value": 72,
          "daysAgo": 5
        },
        {
          "id": "afu",
          "type": "relation",
          "value": 103,
          "daysAgo": 6
        },
        {
          "id": "linjian",
          "type": "governance",
          "value": 60,
          "daysAgo": 7
        },
        {
          "id": "xiaoman",
          "type": "content",
          "value": 120,
          "daysAgo": 8
        },
        {
          "id": "shitou",
          "type": "data",
          "value": 90,
          "daysAgo": 9
        },
        {
          "id": "ahe",
          "type": "ops",
          "value": 30,
          "daysAgo": 10,
          "verifiedBy": "linjian"
        },
        {
          "id": "ahe",
          "type": "content",
          "value": 95,
          "daysAgo": 11
        },
        {
          "id": "aqing",
          "type": "governance",
          "value": 60,
          "daysAgo": 12
        },
        {
          "id": "aqing",
          "type": "time",
          "value": 8,
          "daysAgo": 13
        },
        {
          "id": "zhoushu",
          "type": "trade",
          "value": 72,
          "daysAgo": 14
        },
        {
          "id": "m9",
          "type": "trade",
          "value": 72,
          "daysAgo": 3
        },
        {
          "id": "m10",
          "type": "content",
          "value": 120,
          "daysAgo": 4
        },
        {
          "id": "m11",
          "type": "data",
          "value": 90,
          "daysAgo": 5
        },
        {
          "id": "m12",
          "type": "relation",
          "value": 103,
          "daysAgo": 6
        },
        {
          "id": "m13",
          "type": "governance",
          "value": 60,
          "daysAgo": 7
        },
        {
          "id": "m14",
          "type": "verification",
          "value": 131,
          "daysAgo": 8
        },
        {
          "id": "m15",
          "type": "ops",
          "value": 30,
          "daysAgo": 9,
          "verifiedBy": "linjian"
        },
        {
          "id": "m15",
          "type": "content",
          "value": 95,
          "daysAgo": 10
        },
        {
          "id": "m16",
          "type": "time",
          "value": 15,
          "daysAgo": 10,
          "verifiedBy": "linjian"
        },
        {
          "id": "m16",
          "type": "content",
          "value": 110,
          "daysAgo": 11
        },
        {
          "id": "m17",
          "type": "trade",
          "value": 72,
          "daysAgo": 11
        },
        {
          "id": "m18",
          "type": "content",
          "value": 120,
          "daysAgo": 12
        },
        {
          "id": "m19",
          "type": "data",
          "value": 90,
          "daysAgo": 13
        },
        {
          "id": "m20",
          "type": "relation",
          "value": 103,
          "daysAgo": 14
        },
        {
          "id": "m21",
          "type": "governance",
          "value": 60,
          "daysAgo": 15
        },
        {
          "id": "m22",
          "type": "verification",
          "value": 131,
          "daysAgo": 16
        },
        {
          "id": "m23",
          "type": "ops",
          "value": 30,
          "daysAgo": 17,
          "verifiedBy": "linjian"
        },
        {
          "id": "m23",
          "type": "content",
          "value": 95,
          "daysAgo": 18
        },
        {
          "id": "m24",
          "type": "time",
          "value": 15,
          "daysAgo": 18,
          "verifiedBy": "linjian"
        },
        {
          "id": "m24",
          "type": "content",
          "value": 110,
          "daysAgo": 4
        },
        {
          "id": "m25",
          "type": "trade",
          "value": 72,
          "daysAgo": 19
        },
        {
          "id": "m26",
          "type": "content",
          "value": 120,
          "daysAgo": 20
        },
        {
          "id": "m27",
          "type": "data",
          "value": 90,
          "daysAgo": 3
        },
        {
          "id": "m28",
          "type": "relation",
          "value": 103,
          "daysAgo": 4
        },
        {
          "id": "m29",
          "type": "governance",
          "value": 60,
          "daysAgo": 5
        },
        {
          "id": "m30",
          "type": "verification",
          "value": 131,
          "daysAgo": 6
        },
        {
          "id": "m31",
          "type": "ops",
          "value": 30,
          "daysAgo": 7,
          "verifiedBy": "linjian"
        },
        {
          "id": "m31",
          "type": "content",
          "value": 95,
          "daysAgo": 11
        },
        {
          "id": "m32",
          "type": "time",
          "value": 15,
          "daysAgo": 8,
          "verifiedBy": "linjian"
        },
        {
          "id": "m32",
          "type": "content",
          "value": 110,
          "daysAgo": 12
        },
        {
          "id": "m33",
          "type": "trade",
          "value": 72,
          "daysAgo": 9
        },
        {
          "id": "m34",
          "type": "content",
          "value": 120,
          "daysAgo": 10
        },
        {
          "id": "m35",
          "type": "data",
          "value": 90,
          "daysAgo": 11
        },
        {
          "id": "m36",
          "type": "relation",
          "value": 103,
          "daysAgo": 12
        }
      ]
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
