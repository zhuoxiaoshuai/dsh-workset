# 工作集（dsh-workset）

DSH 的「工作集」插件：把一次任务要用的插件、环境、业务参数和决策提示先整理成方案，再让执行记录按方案回看。**工作集只提供建议**：确认方案只写系统提示词段与日志记录，不拦截、不挂起任何工具调用。

由 `dsh-plugin-kit` 的 `full` 预设生成（宿主工具服务 + 客户端双面单包，`pluginKit.kind: custom`，主区页签挂宿主 `conversation.view` 插槽，页内两视图：`plan` / `record`）；当前以 vendored `dsh-plugin-kit 0.5.0` 构建，包清单按 `pluginKit.checks: "baseline"`、`pluginKit.dshLine: "0.3"` 校验。

运行要求：Node `^24.22.3 || >=26.13.1`（与 kit 0.5.0 一致）。不声明 `engines.dsh`，不做宿主版本门禁、安装不再按 DSH 版本拦截；套件内其它插件口径不一（dsh-visualization / dsh-tool-search / dsh-code-search 声明了），待统一。实现上仍依赖 0.3.0-rc.2 起的 `dsh-session-store`：`appendPluginRecord` / `pluginRecordOf` 从 `dsh-session` 搬到这里，而 `Session.append` 的入参没有 `ignorable` 位——按老写法往日志里塞 `plugin:` 事件，会被 `dsh-session-persistence` 当成未知且必需的记录，整条会话拒读。在 0.3.0-rc.2 之前的宿主上运行会在写方案记录时报错。

## 当前进度

宿主侧（后台）已完成：

- **方案记录**：`plugin:workset/plan` 写入会话日志、读回与校验在 `src/workset/plugin-record.ts`（写走 `dsh-session-store` 的 `appendPluginRecord`，读是本地实现）；缓存、`planAt` / `latestPlan` 与修订号在 `src/workset/plan-store.ts`
- **方案归档**：`plugin:workset/retire` 记录（`src/workset/plugin-record.ts`、`types.ts`）；`POST /plugins/workset/retire` 写归档记录，幂等返回；归档后提示词段退出，调用详情仍可按历史 seq 回看当时方案，重新确认时修订号继续递增（`src/workset/plan-store.ts`）；预设页 `PlanCommitBar` 在已确认状态提供「归档方案」，保留草稿可原样重启任务
- **系统提示词段**：`plugin:workset`（order 190，只在确认后出现，列出用户选择的插件、环境、业务参数与决策提示，供模型参考）与常驻薄段 `plugin:workset/guide`（order 189，说明方案是建议，未确认时直接调用工具、不猜凭证、不反复追问）（`src/workset/prompt.ts`）
- **只做建议**：确认方案只写提示词段与 `plugin:workset/plan` 记录，不注册 `ctx.tools.guard` 或 `tools/pre-execute`；模型调用什么工具、传什么参数由模型自行决定
- **记录操作条**：记录页只陈述「本轮用到哪些插件」，提供「存为模板」（`src/client/record-page.ts`）
- **记录页「存为模板」**：生效方案一键存为项目级模板（环境、插件、决策提示、业务参数与记录开关原样带入，自动命名 `第 N 轮 · 插件A+插件B`），在预设页「模板」里直接应用（`src/client/templates.ts`）
- **页面读写路由**：`/plugins/workset/catalog|state|confirm|retire|rounds|round|header`（`src/workset/routes.ts`）
- **记录页数据派生**：一轮的步骤与调用从日志重算（`src/workset/round.ts`）；请求头只给字段名与字节数（`src/workset/header.ts`）
- **选项提供方接缝**：`ctx.worksetEntries.register(...)`（树节点可选 `promptLabel` 提供提示词专用名称）

页面侧：**执行记录页已按设计补齐**（`src/client/record-page.ts`）：顶栏视图切换 + 轮次下拉、常驻条三态与「回到当前」、>8 步折叠与提示、每步就地展开甘特、检查器四标签（调用：概览/参数/结果/上下文；步骤：概览/输入/结果/上下文）、>200 条虚拟列表、键盘与播报；结果区消费宿主 typed `ToolResultView` 并提供全文浮层；轮次改动条读宿主 `workspace/changes` 汇总；交付产物可经 `present.open` 打开；记录操作条显示本轮用到的插件与「存为模板」。顶部「工作集」页签直接切换预设页（空白新会话在 `conversation.hero.options` 提供入口，点开就地设置预设）；执行环境固定为本机；模板列表支持勾选多个导出 JSON，也支持多文件导入（`/plugins/workset/templates/import`）。
一致性对照与三处有意偏离见 [docs/ui-conformance.md](docs/ui-conformance.md)。

接口契约见 [docs/host-contract.md](docs/host-contract.md)；插件接入只需看单文档 [docs/接入说明文档.md](docs/接入说明文档.md)。

## 命令

```sh
npm install
npm run check          # 类型 + 测试 + 构建（build 内执行产物契约校验）
npm run typecheck
npm test
npm pack               # 产出 dsh-workset-0.4.1.tgz
dsh plugin --profile web add ./dsh-workset-0.4.1.tgz
```

## 目录

```
src/index.ts            宿主装配：提示词段、路由、状态工具
src/workset/            方案形状与校验、记录读写、提示词、路由、登记接缝
src/client/index.ts     注册动作卡片 body、对话主区「工作集」页签（conversation.view）与空白新会话入口（conversation.hero.options）
src/client/pages/       两页占位组件
test/                   宿主单测 + 页面注册冒烟
design-verify/          设计与验证材料归档（方案文档、设计稿、截图、验证证据；不参与 typecheck、构建与打包）
```

## 约束

- 不改工具定义：决策提示只能进系统提示词段，工具描述在调用开始时已被捕获。
- 写操作只走 JSON 路由；resource 路由只接受 GET/HEAD。
- 只做建议：不注册 `ctx.tools.guard` / `tools/pre-execute`，不拦截、不挂起工具调用；模型按提示词段自行取用方案。
- 记录读取一律过 `parsePlanData`，不信任日志里的旧 payload；缺 `ignorable: true` 或类型不符 `plugin:` 语法的事件按「没有方案」处理，不抛错；历史日志里的 guard 拦截码保留在 `round.ts` 的识别表里，仅用于展示。


## License

[Apache-2.0](LICENSE) © 2026 刘帅卓。第三方组件与品牌图形见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；商标不在本许可范围内。
