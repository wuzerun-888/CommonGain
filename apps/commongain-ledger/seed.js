/* 透明账本演示种子数据（纯数据，无逻辑）
 * 36 位虚构成员 + 贡献记录；字段与 shared/engine/contribution.js 对齐：
 *   id 为成员 id，type 为八维之一，value 为贡献分值，daysAgo 为发生时间
 *   time / ops 必须带 verifiedBy（且不得等于本人 id），否则仅存证不计分
 */
(function (root) {
  "use strict";
  root.CG_LEDGER_SEED = {
    defaultGross: 50000,
    members: [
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
    contributions: [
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
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
