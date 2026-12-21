# shared/app-kit —— 场景 App 轻底座

给 `apps/<app-id>/` 场景 App 复用的薄工具层。**源文件只在这里改**，然后拷贝到各场景 App：

```bash
for app in _template commongain-life; do
  cp shared/app-kit/{app-kit.css,app-kit.js} "apps/$app/"
done
cmp -s shared/app-kit/app-kit.js apps/commongain-life/app-kit.js
```

## 提供什么

- `app-kit.css`：颜色、圆角、阴影等设计 tokens；基础 reset；`.cg-compliance`、`.cg-toast` 样式。
- `app-kit.js`（`window.CGAppKit`）：
  - `createStore(prefix)`：localStorage 封装，强制显式前缀（`cg_<短名>_`）；
  - `esc(value)`：HTML 转义；
  - `fmtDate(ts)`：相对时间；
  - `complianceFooter(text?)`：统一合规脚注；
  - `toast(message)`：轻提示。

## 不放什么

- 不放页面、路由、业务数据；
- 不放分配参数（保底/贡献/封顶等只在 `shared/engine/`）；
- 只服务单个 App 的逻辑留在该 App 目录内。

完整约定见 `docs/architecture/应用架构.md`。
