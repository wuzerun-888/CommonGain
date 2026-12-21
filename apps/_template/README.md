# 场景 App 模板

复制本目录即可新开一个场景 App：

```bash
cp -r apps/_template apps/<app-id>
```

然后按顺序做：

1. 改 `app.config.js`：`id`（与目录名一致）、`name`、`tagline`、`storagePrefix`（`cg_<短名>_`）、`compliance`；
2. 写 `README.md`：目标用户、唯一场景、闭环动作、明确不做；
3. 写 `seed.js`（可选）→ `app.js` → `styles.css`；
4. 在 `apps/registry.js` 注册；
5. 跑 `node --check` 与 `node tests/scenario-apps.test.js`。

完整约定见 `docs/architecture/应用架构.md`。
