# 更新日志

更早版本未建档。版本号取自 `package.json`。

## 0.4.12 — 2026-12-24

### 修复

- **执行记录空态不再一律引导「去配置预设」**：`emptyRoundView` 把三种口径分开——整轮调用都被预设隐藏仍是「查看全部」；只有本会话从未确认过工作集时才显示「本会话还没有确认过工作集」与「去预设」；已确认工作集但这一轮没有调用时，显示「第 N 轮没有工具调用」+「预设已确认：<插件>」，其它轮次有调用时给出最近一轮的切换动作（「查看第 N 轮」）。
- 合并记录页重复的插件可读名推算（`pluginLabel`），空态与隐藏来源横幅共用。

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