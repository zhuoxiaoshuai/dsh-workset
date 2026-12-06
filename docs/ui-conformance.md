# 工作集 · 前端一致性对照表

对照对象：`workset-design-verify` 的 `插件工作集-视觉规范-2026-12-06.md`、`插件工作集-体验规范-2026-12-06.md`、`插件工作集-前端落地方案-2026-12-06.md`。

状态含义：
- `done`：按设计做，且有断言或代码位置可核对
- `deviation`：有意偏离，理由见备注
- `blocked`：缺宿主数据源，页面给空态

## 1. 主题与度量

| 设计条目 | 实现位置 | 断言方式 | 状态 |
|---|---|---|---|
| token 映射表（L0/L1/L2、描边、状态色） | `src/client/ui/theme.ts` `HOST_TOKEN` | `assert-contrast.mjs`（106 条，设计工作区）+ 组件内只用 `var(--ws-*)` | done |
| 4 个分组色 + 派生色（失败底 16%、块选中 24%、审批 12%、无记录 18%） | `theme.ts` `GROUP_HEX` / `derived` | 同上 | done |
| 圆角 `--dsw-radius-md|lg|xl` | `theme.ts` `radiusMd/Lg/Xl` | 全仓 grep 无 `--dsw-border-radius` | done |
| 点阵 2px（`r=1`） | `metrics.ts` `dotRadius: 1` | `dotRadius` 常量 | done |
| 文字/数字排版、等宽与 tabular-nums | `primitives.ts` `monoFont`/`tabularStyle`、各组件 | `test/ui-render.test.mjs` 检查标记 | done |
| `<style>` 注入 + inline 兜底 | `src/client/host.ts` `WorksetRoot` | 注入 id 固定 `workset-theme` | done |

## 2. 执行记录页结构

| 设计条目 | 实现位置 | 断言方式 | 状态 |
|---|---|---|---|
| 顶栏 56px：标题 15/500 + 统计 + 视图切换 128px + 轮次下拉 140px | `record-page.ts` `topbar` | 标记检查（标题、Segmented、Select） | done |
| 移动端 48px 标题行 + 28px 统计行；轮次下拉 120px | 同上 `mobile` 分支 | 视觉核对 | done |
| 三档响应式：≥1200 三栏 / 720–1199 检查器 300px / <720 单列 | `tierOf` + `recordGrid|recordGridTablet` | `tierOf` 单测式断言 | done |
| 常驻条 36/40px、三态文案、`role="status"` | `ui/live-bar.ts` `LiveBar` | `ui-render.test.mjs`「本轮已结束」「正在执行」「回到当前」 | done |
| 用户手动滚动后出「回到当前」，点了回滚并恢复跟随 | `record-page.ts` `follow` / `onFlowScroll` / `onBackToCurrent` | 逻辑核对；真机手感未验 | done |
| 流程视图 >8 步：已完成折叠、失败/被拦下/中断永不折叠 | `renderStep` + `canCollapse` | `ui-render.test.mjs` 折叠规则 | done |
| >8 步末端提示「已超过 8 步，切时序更合适」+ 按钮，不自动换视图 | `stepRow` 末端 | 文案断言 | done |
| 每步「展开甘特」就地铺开，不换视图 | `expandedStep` + `stepGantt` | 结构核对 | done |
| 顶栏整轮视图切换（流程 / 时序） | `Segmented` + `view` | 标记检查 | done |
| 轮次下拉：历史轮按页加载 | `GET /plugins/workset/rounds` + `Select` | 宿主单测 `listRounds` | done（一次取全部轮次，未分页——见偏离 1） |
| 时序视图：行 = 插件（≤6）、时间轴 sticky、缩放不改变字号 | `ui/record-timeline.ts` `LaneView` + `Lanes` | 组件原有断言 | done |
| 调用 >200 条启用虚拟列表，移动端不降级 | `MAX_VISIBLE_CALLS=200` + `VirtualList` | 分支核对 | done |
| 检查器固定栏非抽屉；标签条 36px（移动 40） | `record-inspector.ts` `TabBar` | `ui-render.test.mjs` `role="tablist"`、三标签 | done |
| 三标签：参数/声明/请求头；步骤级首标签叫「输入」 | 同上，按 `level` 切文案 | `ui-render.test.mjs` 两个 level | done |
| 参数脱敏 + 折叠（>12 行 / 2048 字节） | `ui/param-block.ts` `ParamBlock` | 组件原有实现 | done |
| callId / seq 可复制 | `CopyableRow` | 标记检查 | done |
| 请求头面板只给字段名与字节数 | `src/workset/header.ts` + `HeaderPanel` | 宿主单测断言 payload 不含字段值 | **deviation（D1）** |
| 请求头懒加载 + LRU 3 | `headerCache` / `HEADER_CACHE_SIZE` | 逻辑核对 | done |
| 审批带 `ApprovalBand`（全页唯一暖色） | — | `approvals: []` | **blocked**：alpha.2 日志无审批事件形状 |

## 3. 状态与数据

| 设计条目 | 实现位置 | 断言方式 | 状态 |
|---|---|---|---|
| 步骤状态优先级 `running > has-failed > has-blocked > interrupted > done` | `src/workset/round.ts` | `host.test.mjs`「running beats failed」 | done |
| 调用状态：成功 / 失败 / 被拦下 / 进行中 / 中断 | `round.ts` | `host.test.mjs` 配对与中断两条 | done |
| `blocked` 只认四个拦截码 | `round.ts` `BLOCK_CODES` | 单测 `INSTANCE_MISMATCH` | done |
| 没结果不虚构结束时间 | `round.ts` `durationMs: null` | 单测断言 `durationMs === null` | done |
| `unlogged`（桥接调用不落盘） | — | 不可判定 | **blocked**：需要宿主 emit 事件，日志里没有痕迹 |
| 整轮重拉，不 merge；选中态独立 | `record-page.ts` 每次取数整轮替换 | 逻辑核对 | done |
| 事件驱动 + 250ms 去抖 | — | 现为 500ms 轮询（仅本轮未收口且页面可见） | **deviation（D2）**：客户端没有 `tools/result` 订阅口 |
| 不做乐观更新 | 记录页全只读 | — | done |

## 4. 无障碍与键盘

| 设计条目 | 实现位置 | 断言方式 | 状态 |
|---|---|---|---|
| 方向键在步骤间移动、Home/End 首末、Esc 取消选中 | `onFlowKeyDown` | 逻辑核对 | done |
| 步骤框 `role="button"`、`aria-current`、`aria-expanded` | `ui/record-flow.ts` | `ui-render.test.mjs` | done |
| 折叠行 `aria-expanded` + `aria-controls` | `CollapsedRow` | 标记检查 | done |
| 播报：轮次切换、折叠、失败出现 | `announcement` + `role="status"` | 逻辑核对 | done |
| 虚拟列表 `aria-setsize` / `aria-posinset` | `ui/virtual-list.ts` | 组件原有实现 | done |
| 「回到当前」用 `behavior: auto` | `scrollIntoView` | 代码核对 | done |

## 5. 有意偏离

1. **轮次下拉一次取全轮**：`/rounds` 返回全部轮次的统计，没有按页加载。日志在宿主内存里，单会话轮次数远小于一页，分页只会多一次请求；若以后轮次上千，再给 `rounds?before=&limit=`。
2. **请求头不渲染值（D1）**：右栏页是旁观位，请求头含会话内容；宿主侧就截断成"字段名 + 字节数"，客户端拿不到原值。
3. **刷新用 500ms 轮询（D2）**：设计要 `tools/result` 事件 + 250ms 去抖。客户端目前拿不到事件订阅口；轮询只在本轮未收口且页面可见时跑，收口即停。等宿主给客户端事件通道再换。
4. **目录靠工具名前缀自动发现（D4）**：六个插件都没注册 `ctx.worksetEntries.register`，目录会是空的、预设页不可用。宿主现在把 `ctx.tools.definitions()` 按前缀归组（`database_*` → 数据库、`remote_*` → 远程执行……），自动发现的条目按"已接入"出现在目录里。正式注册一旦出现，注册声明压过自动发现（`mergeCatalog` 有单测）；分组是启发式的，未识别的工具落进 `工具` 组。
5. **环境只有「本机」（D5）**：alpha.2/alpha.4 都没有 environments 服务包，宿主只暴露 `ToolExecution.environment`，没有可枚举的环境注册表。预设页顶栏保留环境控件但置灰，固定 `local`。
6. **实例段空态（D6）**：`WorksetEntry.validate` 只在注册表里，没有 HTTP 出口，预设页拿不到实例有效性；检查器实例控件显示空态，画布方块不出现「实例失效」红点。
7. **预设页与记录页互跳**：确认后底栏给「查看执行记录」，记录页空态给「先去配置预设」，两处都走 `actions.openTab('record' | 'plan')`。

## 6. 未能验证的部分

- 真机（装进隔离 DSH profile）的滚动跟随手感、聚焦环、主题切换瞬间。
- 审批带、`unlogged` 两种数据形态。
- 200 条/1000 条的帧时间与内存（需要真数据造压）。
- 预设页的拖放手感、方块多于 12 个时的平移（坐标不落盘，刷新后重排）。

以上三项在 `npm run check` 之外，属于"装机后再测"的清单。
