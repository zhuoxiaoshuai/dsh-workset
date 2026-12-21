# 更新日志

更早版本未建档。版本号取自 `package.json`。

## 0.4.1 — 2026-12-21

### 变更

- **只做建议**：工作集不再注册 `ctx.tools.guard` 与 `tools/pre-execute`；确认方案只写系统提示词段与 `plugin:workset/plan` 记录，不拦截、不挂起工具调用。
- 移除三层一致性 guard（`src/workset/guard.ts`）、环境按需确认条（`src/workset/env-offer.ts`、`src/client/ui/env-offer-bar.ts`）与执行报告导出 / 方案覆盖度（`src/workset/report.ts`、`src/client/report.ts`）。
- 执行环境固定为本机，页面不再读取环境注册表；选项提供方接缝移除 `needsEnvironment`。
- 记录操作条改为陈述本轮用到的插件并提供「存为模板」。
- 历史日志里的 guard 拦截码保留识别，仅用于展示旧记录。
- 文档（`README.md`、`docs/host-contract.md`、`docs/接入说明文档.md`）与测试同步更新。

### 工程

- `test` 改为 `scripts/test.mjs`：测试目录为空时直接失败；`check` 去掉 `--if-present`，不再静默跳过测试。
- `THIRD_PARTY_NOTICES.md` 对齐 `dsh-plugin-kit 0.5.0`；README 修正 `engines.dsh` 表述与安装包名。
- 新增 GitHub Actions CI（`npm ci && npm run check`）。