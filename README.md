# 工作集（dsh-workset）

DSH 的「工作集」插件：把一次任务要用的插件、实例、环境和决策提示先确认成方案，再让执行记录按方案回看。

由 `dsh-plugin-kit` 的 `full` 预设生成（右侧栏页 + 宿主工具服务双面单包，`pluginKit.kind: custom`，两页：`plan` / `record`）；当前以 vendored `dsh-plugin-kit 0.4.0` 构建，包清单按 `pluginKit.checks: "baseline"` 校验。

运行要求：DSH 宿主 `>=0.3.0-rc.2 <0.4.0`，Node `^24.22.3 || >=26.13.1`（与 kit 0.4.0 一致）。下限取 0.3.0-rc.2：`appendPluginRecord` / `pluginRecordOf` 从这一版起搬出 `dsh-session`、由 `dsh-session-store` 提供，本包的记录读写按该版本实测（`src/workset/plugin-record.ts`）；上界留到 0.4，因为 0.3 之后是否还保留这套 plugin 记录接口尚未验证。

## 当前进度

宿主侧（后台）已完成：

- **方案记录**：`plugin:workset/plan` 写入会话日志，读取从日志重建（`src/workset/plan-store.ts`，读写形状见 `src/workset/plugin-record.ts`）
- **系统提示词段**：`plugin:workset`，order 190，只在确认后出现（`src/workset/prompt.ts`）
- **一致性 guard**：环境 / 实例 / 未声明三层，拒绝带 `ENV_MISMATCH`、`INSTANCE_MISMATCH`、`INSTANCE_UNKNOWN`（`src/workset/guard.ts`）
- **页面读写路由**：`/plugins/workset/catalog|state|confirm|rounds|round|header`（`src/workset/routes.ts`）
- **记录页数据派生**：一轮的步骤与调用从日志重算（`src/workset/round.ts`）；请求头只给字段名与字节数（`src/workset/header.ts`）
- **选项提供方接缝**：`ctx.worksetEntries.register(...)`

页面侧：**执行记录页已按设计补齐**（`src/client/record-page.ts`）：顶栏视图切换 + 轮次下拉、常驻条三态与「回到当前」、>8 步折叠与提示、每步就地展开甘特、检查器四标签（调用：概览/参数/结果/上下文；步骤：概览/输入/结果/上下文）、>200 条虚拟列表、键盘与播报；结果区消费宿主 typed `ToolResultView` 并提供全文浮层；轮次改动条读宿主 `workspace/changes` 汇总；交付产物可经 `present.open` 打开。预设页 `plan` 仍是空页。
一致性对照与三处有意偏离见 [docs/ui-conformance.md](docs/ui-conformance.md)。

接口契约见 [docs/host-contract.md](docs/host-contract.md)。

## 命令

```sh
npm install
npm run check          # 类型 + 测试 + 构建 + 产物契约
npm run typecheck
npm test
npm pack               # 产出 dsh-workset-0.3.0-rc.2.tgz
dsh plugin --profile web add ./dsh-workset-0.3.0-rc.2.tgz
```

## 目录

```
src/index.ts            宿主装配：guard、提示词段、路由、状态工具
src/workset/            方案形状与校验、plugin 记录读写、guard、提示词、路由、登记接缝
src/client/index.ts     两页注册（plan 带输入框入口，record 不带）
src/client/pages/       两页占位组件
test/                   宿主单测 + 页面注册冒烟
```

## 约束

- 不改工具定义：决策提示只能进系统提示词段，工具描述在调用开始时已被捕获。
- 写操作只走 JSON 路由；resource 路由只接受 GET/HEAD。
- guard 内不抛错：采集或判断失败降级为放行并记日志，否则一次异常会拦下全部调用。
- 记录读取一律过 `parsePlanData`，不信任日志里的旧 payload。
- 已知阻塞：vendored `dsh-plugin-kit 0.4.0` 的包清单校验写死 `engines.dsh` 必须收 0.2.x、排除 0.3.x（`lib/build/check.js` 的 `admitsDsh02`），所以 0.3 区间会让 `npm run check` 在 build 阶段报 `engines.dsh must admit 0.2.x and exclude 0.3.x`；kit 发版前本仓 check 无法全绿，typecheck 与 test 不受影响。


## License

[Apache-2.0](LICENSE) © 2026 刘帅卓。第三方组件与品牌图形见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；商标不在本许可范围内。
