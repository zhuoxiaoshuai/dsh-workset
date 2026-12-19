# docs 索引

面向外部读者的产品文档是仓库根目录的 [README.md](../README.md) 与 [README.en.md](../README.en.md)。本目录是**源码仓内部文档**，不随 npm 包分发（`package.json` 的 `files` 不含 `docs`）。

## 现在仍然有效的

| 文件 | 解决什么问题 | 读者 |
| --- | --- | --- |
| [host-contract.md](host-contract.md) | 宿主侧接口契约：`plugin:workset/plan` / `retire` / `env-policy` 三种记录的形状、20 条 `/plugins/workset/*` 路由、错误码 | 改后端、接页面的人 |
| [接入说明文档.md](接入说明文档.md) | 插件作者接入工作集的唯一文档：注册条目 → 声明字段 → 声明 `arg` 被 guard 核对 → 值进提示词 | 写其它插件的作者 |
| [ui-conformance.md](ui-conformance.md) | 前端与设计基线的逐条对照，含三处有意偏离与未能验证项 | 改页面前先看 |

## 带日期的过程记录（不代表当前行为）

下面几篇都是 2026-12 改造期的记录，文首各有一句"本文为当时记录"的声明。仓库在 2026-12-14 移除了「目标 / 实例」概念，文中凡出现 `INSTANCE_MISMATCH`、实例下拉、`readOnly` 开关的地方都已失效，现行契约以 `host-contract.md` 与 `接入说明文档.md` 为准。

| 文件 | 是什么 |
| --- | --- |
| [conformance-host.md](conformance-host.md) | 宿主侧静态符合性比对（带证据表） |
| [conformance-frontend.md](conformance-frontend.md) | 前端侧静态符合性比对 |
| [code-review.md](code-review.md) | 代码评审报告（R-01 … R-10） |
| [design-gap-plan.md](design-gap-plan.md) | 符合性改造合稿（含执行顺序与回归口径） |
| [plan-option-1.md](plan-option-1.md)、[plan-option-2.md](plan-option-2.md) | 两套改造方案选型记录 |

## 已合并 / 已取代

| 文件 | 状态 |
| --- | --- |
| [tree-multi-select-field.md](tree-multi-select-field.md) | 已被 `接入说明文档.md` 取代，保留作历史设计记录 |
| [plugin-environment-fields.md](plugin-environment-fields.md) | 已合并进 `接入说明文档.md`，本文件只剩一句指向 |

## 不在本目录

- `../design-verify/`：设计渲染图、方案文档与验证证据（124 张 PNG + 测量脚本）。**不是实机截图**，不参与 typecheck、构建与打包。
- 界面元素与使用流程说明：只在根目录 README 里维护，不要在这里另写一份，否则两处会分叉。
