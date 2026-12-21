# 共盈生活（commongain-life）

> 身边小店共建推荐 App —— 从日常购物与民生服务切入的第一个场景 App 原型。

## 定位

- **目标用户**：社区居民（消费者/共建者）+ 社区小店、菜市场摊主、本地服务店主；
- **唯一场景**：身边小店的真实体验分享与有用验证；
- **闭环**：小店被看见 → 共建者分享真实体验 → 邻居验证有用 → 贡献被记录 → 规则公开可讨论；
- **明确不做**：支付、下单、配送、返利、钱包、IM、积分交易、多级邀请奖励。

## 如何运行

直接用浏览器打开 `index.html`（零依赖、无需构建），数据仅存本地 `localStorage`（前缀 `cg_life_`）。

## 结构

```text
index.html      入口
app.config.js   App 元数据
seed.js         演示种子数据
app.js          状态、渲染、交互
styles.css      专属样式
app-kit.*       shared/app-kit 拷贝（不手改）
```

## 验证

```bash
node --check app.js
node tests/scenario-apps.test.js
```
