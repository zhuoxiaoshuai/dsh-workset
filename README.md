# 工作集（dsh-workset）

给用 DSH 跑外部系统任务的人：动手前先把「用哪些插件、在哪个环境、按什么业务参数」确认成一份方案，之后的工具调用按这份方案核对；跑完在同一个页签里按轮次回看每一步调了什么、有没有跑出方案，并能导出成 Markdown / JSON。

它不执行任何业务，只做两件事——**把方案问清楚**（系统提示词段 + 调用前核对）和**把执行记录摊开**（会话日志 → 步骤/调用视图）。

![version](https://img.shields.io/badge/version-0.3.4-blue)
![license](https://img.shields.io/badge/license-Apache--2.0-green)
![platform](https://img.shields.io/badge/platform-DSH%20conversation%20tab-lightgrey)
![node](https://img.shields.io/badge/node-%5E24.22.3%20%7C%7C%20%3E%3D26.13.1-brightgreen)

中文 | [English](README.en.md)

## 目录

- [为什么用它](#为什么用它)
- [安装](#安装)
- [三步看到第一个结果](#三步看到第一个结果)
- [首次完整流程](#首次完整流程)
- [界面的两个视图](#界面的两个视图)
- [数据存在哪里](#数据存在哪里)
- [权限与边界](#权限与边界)
- [故障排查](#故障排查)
- [救急路径](#救急路径)
- [版本与兼容](#版本与兼容)
- [能力边界](#能力边界)
- [开发与测试](#开发与测试)
- [文档索引](#文档索引)
- [许可证](#许可证)

## 为什么用它

**1. 参数是猜的，还是确认过的**

没有它：模型自己决定连哪个库、查哪些表、走哪个地址，问一遍答一遍，换个会话再来一遍；写进对话里的约束下一轮就被上下文挤掉了。

有它：预设页把插件拖进画布，填一次业务参数和决策提示，点「确认并开始」。确认值写进系统提示词段（`src/workset/prompt.ts:78`），也写进会话日志；同一份方案重复确认不会产生新记录（`src/workset/routes.ts:93`）。

**2. 越界调用事后才知道**

没有它：方案写在便签上，模型调了别的库，只有代码报错时你才发现。

有它：`ctx.tools.guard()` 在工具执行前核对三层——方案范围、执行环境、声明的业务参数，不一致直接拒绝，错误码是 `PLAN_SCOPE` / `ENV_MISMATCH` / `PARAM_MISMATCH` / `PARAM_MISSING`（`src/workset/guard.ts:16`），拒绝原因回到对话里，也能在记录页看到带该错误码的方块。

**3. 干完不知道干了什么**

没有它：翻会话历史往上滚，靠肉眼找哪一步调了什么、失败了几次。

有它：执行记录页把一轮拆成步骤和调用（状态、耗时、用量、拦截码），顶部覆盖条写「方案覆盖 3/4 · 未调用：… · 方案外 1 个来源 / 2 次」，整轮可导出 Markdown 或 JSON（`src/workset/report.ts`）。

## 安装

前置条件：

| 项 | 要求 | 出处 |
| --- | --- | --- |
| DSH 宿主 | **≥ `0.3.0-rc.2`**。0.3 起宿主把插件记录的接收方搬进 `@deepseek-ai/dsh-session-store`，写方案要走它的 `appendPluginRecord`；本仓开发依赖就锁在这个版本 | `package.json` devDependencies；`src/workset/plugin-record.ts:14` |
| 宿主插槽/服务 | 客户端 inject `slots` / `sessions` / `uiSession` | `src/client/index.ts:10` |
| 宿主服务（后台） | `connection`、`connection.authentication`、`webServer`、`sessions`、`tools`、`systemPrompt` | `src/index.ts:20` |
| Node | `^24.22.3 \|\| >=26.13.1`（只影响自己构建，安装不看它） | `package.json` `engines.node` |
| 宿主版本门禁 | 不声明 `engines.dsh`，安装与启动不会被版本区间拒绝 | `package.json` |

宿主低于这个版本会发生什么、怎么判断、怎么恢复，只写在[救急路径](#救急路径)第 2 段；这里只留结论，升级宿主前先看那一段。

两条路径的分工：路径二从源码产 tgz，路径一拿现成 tgz 装。**本仓不附 tgz**，路径一用的包只有两个来源——路径二 `npm pack` 的产物，或发布方给你的包。

命令里的 `--profile desktop` 指桌面应用。DSH 把桌面端和网页宿主分成两个 profile，装进 `web` 的插件不会出现在桌面端，`dsh plugin --profile desktop list` 也看不到它；用的是网页宿主，就把下面每条 `dsh plugin` 命令里的 `desktop` 换成 `web`。

路径一，已有 tgz 时直接装：

```sh
dsh plugin --profile desktop add ./dsh-workset-0.3.4.tgz
```

`# NOT_RUN: 本沙箱没有 dsh CLI（command -v dsh 退出 1），未在真实宿主上执行`

**Result:** 命令退出码 0；重启 DSH 后对话主区顶部的页签行出现「工作集」（没有就看[救急路径](#救急路径)第 1 段）。

路径二，从源码一路到 tgz 再装（需要 Node 24，`engines.node` 是 `^24.22.3 || >=26.13.1`）：

```sh
git clone https://github.com/zhuoxiaoshuai/dsh-workset.git
cd dsh-workset
npm install
npm run build
npm pack                 # 产出 dsh-workset-0.3.4.tgz
dsh plugin --profile desktop add ./dsh-workset-0.3.4.tgz
```

`# NOT_RUN: clone 地址 2026-12-20 实测可访问（HTTP 200）；npm install / npm run build / npm pack 和 dsh 那两行本轮都没执行（沙箱无 dsh CLI；build 会写 lib/，本轮只读）`

**Result:** `npm pack` 结束时打印 `dsh-workset-0.3.4.tgz` 与文件清单，仓根出现同名 tgz（名字来自 `package.json` 的 `name` + `version`，见[版本与兼容](#版本与兼容)）；后面接 `dsh plugin add` 一条，结果同路径一。`npm pack` 会先跑 `prepack`（= `npm run build`），build 没过就不会有 tgz。

装完之后共同的结果：打开对话主区，页签行里「对话」右边一个就是「工作集」，列宽不够时被折进行末的「…」菜单（`src/client/workset-view.ts:47-72`）；点开默认停在「执行记录」，没调用时提示「这一轮还没有工具调用」。

卸载：

```sh
dsh plugin --profile desktop remove dsh-workset
```

`# NOT_RUN: 无 dsh CLI；子命令名以 dsh plugin --help 为准`

**Result:** 命令退出 0，重启 DSH 后页签消失。会话日志里的方案记录不会被删（卸载只移除插件文件）；装回同一版本后方案还在，依据是读取实现只认 `ignorable === true` 的 `plugin:` 记录（`src/workset/plugin-record.ts:37-41`），这一条**没在真实宿主上跑过**。

## 三步看到第一个结果

1. 在对话主区页签行点「工作集」（「对话」右边一个；列宽不够时点行末「…」再选「工作集」）。

   **Result:** 页内出现「执行记录 / 预设」两个文字页签，默认停在「执行记录」，没调用时提示「这一轮还没有工具调用」。

2. 切到「预设」，在左侧「插件目录」里点一个插件（或拖进中间画布）。

   **Result:** 画布出现该插件方块，右侧「检查器」显示它的声明摘要、业务参数和决策提示输入框；底部动作条从「至少加入 1 个插件后可保存」变成插件数与工具数统计。

3. 改需要改的参数，点右下「确认并开始」。

   **Result:** 状态芯片变「已确认」，顶栏出现只读的 `rev 1`（或更大修订号），页面提示「已确认 · 点顶部「对话」继续」；模型这一轮起按方案执行，首页签的覆盖条不再是「未确认方案」。

## 首次完整流程

下面这条链路是一次真实的使用顺序，每步都写清看到什么。

1. **看环境。** 预设页顶栏右侧有「环境」。会话里只观察到本机时它是只读胶囊「本机（默认）」；出现过外部环境后变成下拉。

   **Result:** 能选到本机以外的环境时，说明这个会话里已经有调用落在过其它环境（`src/workset/env-offer.ts:228-239`）。

2. **加插件、写决策提示。** 检查器最下面是「决策提示」，200 字上限，超出截断而不报错（`src/workset/types.ts:12`）。

   **Result:** 输入框下方标「模型可见 · 写入会话日志」——这行是给你的提醒：写进去的话会进系统提示词。

3. **填业务参数。** 字段由插件声明（文本 / 数字 / 布尔 / 单选 / 多选 / 树形单选 / 树形多选）；下拉和树是现查的，旁边有「刷新选项」（`src/client/ui/plan-inspector.ts:299-304`）。

   **Result:** 确认时按当前声明校验，不合法整单不落盘，报错写在下方的操作结果里（`src/workset/routes.ts:61-80`）。

4. **确认方案。** 点「确认并开始」，修订号 +1。改完不保存会显示「修订未保存」，主按钮变「保存修订」，旁边多一个「放弃修订」。

   **Result:** 顶栏 `rev N` 变化；已确认状态下主按钮退成「已确认」并禁用，位置不跳。

5. **执行时看记录。** 回「执行记录」，轮次下拉默认「最新一轮」；流程视图按步骤列调用，时序视图是甘特；右侧检查器四个标签（概览 / 参数·输入 / 结果 / 上下文）。页面每 500ms 拉一次增量（`src/client/record-page.ts:78`）。

   **Result:** 新调用会自己出现在列表里；被 guard 拦下的调用状态是「拦截」并带错误码。

6. **收尾。** 覆盖条右侧可以「导出 Markdown」「导出 JSON」或「存为模板」；不需要这套约束了点「归档方案」。

   **Result:** 导出的文件下载到本机（不进提示词、不进模型上下文，`src/workset/report.ts:4-5`）；归档后提示词段与核对立即停用，插件与参数留成草稿，可重新确认。

## 界面的两个视图

宿主页签只有一个「工作集」，里面两个视图，共用一条顶栏。**执行记录**是默认页，**预设**是低频配置页（`src/client/workbench-page.ts:9-12`）。

### 预设（配置方案）

| 区域 | 有什么 | 干什么 |
| --- | --- | --- |
| 左：插件目录 | 搜索框「搜索插件或工具」；「已接入插件」按分类分组；「自动发现工具」按工具名前缀分组 | 点一下或拖进画布就把插件加进方案；点已加入的插件选中它 |
| 中：画布 | 插件方块、缩放（适配 / 缩小 / 放大）、第 n+1 个格子的虚线占位块 | 排版与选中；占位块永远保留一个，用来接下一次拖入 |
| 右：检查器 | 声明摘要（只读）、业务参数、执行记录开关（在记录页显示）、决策提示（模型可见） | 所有需要人填的东西都在这里 |
| 底：动作条 | 状态芯片（未确认 / 已确认 / 修订未保存）、插件与工具统计、「归档方案」「撤销」「放弃修订」、「确认并开始 / 保存修订 / 已确认」 | 提交方案 |

顶栏还有「模板」「保存模板」和「环境」。从环境确认条跳进来时，会多一个「← 返回对话」（`src/client/plan-page.ts:897-928`）。

插件为什么会出现在目录里：插件注册了 `worksetEntries`（正式声明，带显示名、分类、业务字段），或者没注册但工具名有命名空间前缀（`database_query` → 自动发现成 `database`）。工作集自己的工具不进目录（`src/workset/discover.ts:11-62`）。

### 执行记录（回看执行）

| 区域 | 有什么 | 干什么 |
| --- | --- | --- |
| 顶栏 | 视图切换（流程 / 时序）、轮次下拉、「插件」过滤、「查看全部 / 按预设隐藏」 | 换视角、换轮次、按来源过滤 |
| 流程视图 | 步骤块 + 调用行，每步可就地展开甘特；超过 8 步折叠 | 按时间顺序看这一轮做了什么 |
| 时序视图 | 甘特条 + 缩放（适配 / 缩小 / 放大） | 看并行与耗时分布 |
| 右侧检查器 | 四个标签：概览 / 参数（步骤为「输入」）/ 结果 / 上下文 | 单次调用的参数原文、结果（类型卡或原始结果）、上下文窗口 |
| 覆盖条 | 「方案覆盖 X/Y · 未调用：… · 方案外 N 个来源 / M 次」+ 导出 Markdown / JSON +「存为模板」 | 判断有没有跑出方案，并把这一轮存成凭证 |

记录来自会话日志重算，不另存一份（`src/workset/round.ts:1-9`）：一轮的步骤与调用按日志顺序派生，结果正文按 seq 懒加载，列表超过 200 条走虚拟列表（`src/client/record-page.ts:92`）。

## 数据存在哪里

| 数据 | 位置 | 生命周期 |
| --- | --- | --- |
| 方案（`plugin:workset/plan`） | 会话日志，带 `ignorable: true` 的插件记录 | 随会话持久化，重启后从日志重建；修订号最大的那条生效（`src/workset/plan-store.ts:1-7`） |
| 方案归档（`plugin:workset/retire`） | 同上 | 每归档一次写一条；最后一条归档晚于最后一条方案时，当前没有生效方案，修订号不清零 |
| 环境自动提示的频控（`plugin:workset/env-policy`） | 同上 | 记「提示过 / 跳过了」，保证每个会话最多自动弹一次确认条 |
| 模板 | 项目目录 `.dsh/workset/templates.json`；项目根不可写时退到 `~/.dsh/workset/templates/<sha256>.json` | 同一项目目录下的会话共享一份；退到用户目录时页面标「不随项目迁移」（`src/workset/template-store.ts:96-105`） |
| 待确认的环境 offer、观察到的执行环境 | 进程内存 | 重启即丢；不落盘（`src/workset/env-offer.ts:200-207`） |
| 执行记录与报告 | 不落盘：从会话日志现算，导出时由浏览器下载 | 报告只在用户点导出时生成 |

没有任何数据库、没有独立服务端、没有云端同步。方案与记录都跟着会话走：换宿主、删会话，方案就没了；模板跟着项目目录走。

限额：提示 200 字；单个模板最多 50 个插件，模板最多 100 个，名称 60 字、备注 200 字（`src/workset/template-store.ts:64-67`）；一份报告最多收录 500 条调用，参数在 JSON 里截 500 字、Markdown 里截 160 字（`src/workset/report.ts:16-20`）。

## 权限与边界

工作集不执行工具，也不碰凭证。它夹在两处：调用前（guard）和事后的记录（只读日志）。

| 动作 | 人（页面） | AI（模型） | 说明 |
| --- | --- | --- | --- |
| 读插件目录、字段声明 | 可以 | 不读 | 目录只给页面用；模型看到的是确认后的提示词段 |
| 写方案、改方案 | 可以，点「确认并开始 / 保存修订」 | 不可以 | 两条入口：`POST /plugins/workset/confirm`（显式确认 / 保存修订，`src/workset/routes.ts:547-564`）和 `POST /plugins/workset/env-offer/decision` 的 `continue` / `manual`（在环境确认条上就地确认，两条都落到 `confirmPlan`：`:280-353`、`:338`、`:349`）；模板另有 `templates/create`、`update`、`import`、`delete` 四条（`:450`、`:472`、`:495`、`:513`）写项目目录的 `templates.json`。9 条 POST 里归档那条在下一行、`field-options` 与 `field-options/batch` 只现查选项不落盘；这批写路由都带 `sessionId`，20 条路由一律 `auth: 'required'` |
| 归档方案 | 可以，弹窗二次确认（`src/client/plan-page.ts:665`） | 不可以 | `POST /plugins/workset/retire`，幂等；归档后提示词段与 guard 立即停用，要重新确认才恢复生效——「停用」这一步不可逆，插件与参数留成草稿 |
| 越过方案调工具 | — | 被拒绝 | 只看确认时注入的那批工具；`strict` 方案下，已登记但不在方案里的插件工具也拒（`src/workset/guard.ts:59-67`、`:162`） |
| 读执行记录 | 可以 | 只有确认后的方案进提示词；调用明细不进 | 报告不进提示词（`src/workset/report.ts:4-5`） |
| 看请求头 | 只看到字段名与字节数 | 不读 | 宿主侧就把值截掉，页面拿不到原值（`src/workset/header.ts:1-6`） |
| 凭证 | 工作集不收 | 不收 | 环境确认条的说明框直写「只收业务参数；凭证请在插件自身设置中配置，不要在此输入密码或 Token」（`src/client/ui/env-offer-bar.ts:292`） |

**什么会离开本机：** 只有你填进方案的业务参数与决策提示。它们进系统提示词段，随对话发给你配置的模型服务——这一点和你在对话里直接打字没有区别。工作集自身不发任何出网请求（`src/` 里的 `fetch` 只打 `/plugins/workset/*` 本机路由）。

**结果不确定怎么办：** 一次调用显示「拦截」并带 `PLAN_SCOPE` / `ENV_MISMATCH` / `PARAM_MISMATCH` / `PARAM_MISSING`，说明工作集在工具执行**之前**拒了它，工具没跑，不要当成功；显示「失败」是工具自己报错，工作集没拦。两种情况都先看记录页的检查器（概览 → 状态、参数 → 实际传了什么），再决定是改方案重确认，还是改任务。

**guard 的边界：** 采集或判断出错时它降级放行并记一条日志，不抛错（`src/workset/guard.ts:168-172`）。所以一次「没被拦」不等于「一定合乎方案」，只能说明三层核对都没判出冲突。

## 故障排查

| 症状 | 先看什么 | 去做 |
| --- | --- | --- |
| 顶部页签行没有「工作集」 | 列宽、profile | 页签行末尾点「…」看是否被折叠；再确认插件装进了当前 profile（`dsh plugin --profile desktop list`，`NOT_RUN`） |
| 页签在，页面报「取不到方案」/「取数失败」 | 浏览器开发者工具里 `/plugins/workset/state` 的状态码 | 404 是宿主侧没加载（看[救急路径](#救急路径)第 2 段）；401/403 是认证或来源没过（看第 5 段） |
| 点「确认并开始」没反应 | 画布是不是空的 | 空画布时按钮禁用，动作条写「至少加入 1 个插件后可保存」；先从左侧目录加插件 |
| 参数填了，模型仍乱调 | 检查器里的「决策提示」和状态芯片 | 提示超 200 字会被截断；状态不是「已确认」时提示词段根本没进上下文 |
| 模型调用被拦，提示 `PARAM_MISMATCH` 等 | 记录页检查器「参数」标签 | 拒绝原因写清了期望值与实际值；按它改方案并「保存修订」，或直接改调用 |
| 执行记录是空的 | 轮次下拉、插件过滤 | 下拉选「最新一轮」；过滤停在某个来源时点「查看全部」；提示「这一轮的调用都被预设隐藏了」说明该插件关了「在记录页显示」 |
| 环境确认条不出现 | 页签是否打开、是否已提示过 | 每个会话最多自动提示一次，跳过或提示过就不再弹；页签没打开时后端不会挂起调用（`src/workset/env-offer.ts:368`） |
| 导入模板失败 | 文件格式 | 只吃工作集导出的 JSON；单模板最多 50 个插件；项目目录不可写时模板落在用户目录，页面会标「不随项目迁移」 |

## 救急路径

**1. 装完页签没出现**

按顺序排除：包是否真的装进了当前 profile → 宿主是否重启过 → 顶部页签行是不是把它折进了「…」。页签注册在 `src/client/index.ts:27-51`，辅助入口（环境确认条）单独 try/catch，它们挂了不影响页签，所以「页签在、确认条不在」是另一个问题，别混。

**Result:** 三项都过关后，页签行里能看到「工作集」，点开默认停在「执行记录」，空态写「这一轮还没有工具调用」。三项里只有「profile」那步要敲命令（`dsh plugin --profile desktop list`，**`NOT_RUN`**，本轮没在真实宿主上执行，输出未验证）。

**2. 宿主版本过低：会话读不出来（重点）**

先分清三种现象，它们的处置完全不同：

| 现象 | 含义 | 处置 |
| --- | --- | --- |
| 页签在，所有 `/plugins/workset/*` 返回 404 或页面一直「取数失败」 | 宿主侧半区没激活 | 升级宿主；这是加载问题，不是数据问题 |
| 方案能看，点「确认并开始」报错 | 宿主侧加载了，但写记录失败 | 升级到[前置条件](#安装)里的 ≥ `0.3.0-rc.2`；写入口依赖 `appendPluginRecord` |
| 会话列表里能看见，点开消息区空白或直接读取失败 | 日志里有一条缺 `ignorable` 的 `plugin:` 记录，读取方把它当未知且必需的记录，整条会话拒读 | 见下面的恢复顺序 |

为什么会有第三条：宿主 0.3 把插件记录的接收方搬到了 `dsh-session-store`，`Session.append` 的入参没有 `ignorable` 位——按老写法往日志里塞 `plugin:` 事件，`dsh-session-persistence` 会当成未知且必需的记录，整条会话拒读（`src/workset/plugin-record.ts:1-11`，`docs/conformance-host.md:76`）。0.3.4 的写入口只走 `appendPluginRecord`，信封的 `ignorable: true` 由 store 固定写入，插件改不了（`src/workset/plugin-record.ts:44-50`）。

判断方法：出问题的是不是**这个插件装上去之前就存在**的老会话，还是装了之后才新建的？后者坏说明写入路径不对，前者更可能是旧版本写过一条坏记录。具体到日志文件层怎么定位那条记录，本仓没有提供脚本，**未验证**。

恢复顺序：

1. 升级宿主到 ≥ `0.3.0-rc.2` 再打开该会话。读取侧只认 `ignorable === true` 且类型符合 `plugin:` 语法的记录，其它一律按「没有方案」降级、不抛错（`src/workset/plugin-record.ts:37-41`，`test/plugin-record.test.mjs` 覆盖）。这能不能救回已经被判死的会话，取决于读取方对未知记录的处理，**未验证**。

   **Result:** 能打开时消息正文回来了；若页面显示「未确认方案」，说明那条记录被判成「没有方案」——重新确认一次即可，确认会写一条新记录。

2. 仍打不开时：先把会话日志文件整个备份，再走宿主自己的会话修复/清理流程删掉那条 `plugin:` 记录。本仓不提供修复脚本，也没实测过这条路径（**未验证**）。

   **Result:** 坏记录只有一条时，删掉后会话应能打开；删错别的记录会丢消息，所以先整份备份（**未验证**）。日志文件的具体目录由宿主决定，本仓不记录该路径。

3. 不要为了让它能开而回头用会写 `plugin:` 的老版本——那只是多写一条坏记录。

**降级后旧会话还能不能打开：** 能。带 `ignorable: true` 的插件记录在设计上就是给旧读取方忽略的（`docs/conformance-host.md:80`），降级后最多看不到方案（记录页与 guard 都不生效），消息正文不受影响。这条依据的是宿主契约与本仓的读取实现，**没有在真实旧宿主上跑过**。

**3. 回退到上一版**

```sh
dsh plugin --profile desktop remove dsh-workset
dsh plugin --profile desktop add ./dsh-workset-<previous>.tgz
```

`# NOT_RUN: 无 dsh CLI；本仓不归档历史 tgz，上一版需要你自己保留的 npm pack 产物`

**Result:** 回退完成后重启 DSH，页签在，记录页读不到部署后的方案（降级后 guard 与提示词段都不生效），消息正文不受影响。

回退前记住两件事：方案记录留在会话日志里，降级后读不到（恢复版本后又能读到）；模板文件按项目目录存放，格式 `version: 1`，不接受更早的格式（`src/workset/template-store.ts:111-120`）。

**4. 页面白屏或一直转圈**

先硬刷新一次（页面是宿主内嵌的 web 视图，旧 bundle 会被缓存）。还是白屏就看开发者工具 Console 的第一条错误：`window.__ModuleLoader__` 加载失败通常是宿主版本与客户端产物不匹配，不是页面代码问题。

**Result:** 硬刷新后页面恢复成「工作集」两个页签；Console 第一条仍报 `__ModuleLoader__` 失败时按宿主/产物不匹配处理——升级或回退宿主，不要改页面。

**5. 权限被拒：页面一直「取数失败」，接口 401 / 403**

症状：页签在，页面提示「取数失败」或「取不到方案」，状态码不是 404 而是 401（或 403）。404 是宿主半区没激活，走第 2 段；401/403 是请求没通过宿主认证或来源检查，处置完全不同。

判断：20 条 `/plugins/workset/*` 路由全是 `auth: 'required'`（`src/workset/routes.ts`；`grep -c "auth: 'required'" src/workset/routes.ts` 得 20）。认证发生在 handler 之前，插件看不到这次请求，也给不出自己的错误码——所以页面上只会是通用取数失败，不会出现 `PLAN_SCOPE` 这类字样。401 是没带宿主会话；403 更可能是请求不是从宿主页面发出的，例如在系统浏览器里直接打开那个地址（403 这一条参照兄弟插件 `dsh-api-workbench` 记录的宿主 fence 行为，本仓未单独实测，**判断**）。

恢复：

1. 在 DSH 面板里重新打开页签，别用外部浏览器直接开 `/plugins/workset/*`——这些地址要宿主会话，外部浏览器拿不到。
2. 仍 401 就回到正常登录态重开面板；重登不影响已有方案（方案在会话日志里，不在页面内存）。
3. 顺手确认插件在不在当前 profile：`dsh plugin --profile desktop list`（`NOT_RUN`，本轮没执行，输出未验证）。

**Result:** `/plugins/workset/state` 回到 200，页面「执行记录」的空态回到「这一轮还没有工具调用」，切「预设」能看到插件目录。

回滚不了什么：401/403 在 handler 之前就被拒，没有写进任何方案或模板，不用回退版本，也不会因为重登丢数据。这一段的命令只有第 3 步一条，其余是界面操作。

**6. 数据损坏：模板列表变空，或者会话一打开就空**

两种症状，坏的东西不同：

| 现象 | 坏在哪 | 依据 |
| --- | --- | --- |
| 预设页的模板列表突然变空、导入模板报格式错误 | 模板文件 | `src/workset/template-store.ts:314-325` |
| 某个会话打开是空白消息区 | 会话日志里一条坏的 `plugin:` 记录 | 第 2 段第 3 条现象 |

模板文件位置（`src/workset/template-store.ts:96-105`）：项目根 `.dsh/workset/templates.json`；项目根不可写时退到 `~/.dsh/workset/templates/<项目路径的 sha256>.json`，页面标「不随项目迁移」。

判断：模板文件整份解析，JSON 不合法或 `version` 不是 `1` 就整份当空表，同时把坏文件复制成同目录 `<文件名>.bak` 留证（`src/workset/template-store.ts:314-325`）；单条模板格式不对只丢那一条，其余照常（`src/workset/template-store.ts:149-168`）。

恢复（命令都是普通 shell 命令，改的是模板文件，不碰会话）：

```sh
ls -l .dsh/workset/          # project root: check templates.json / templates.json.bak
```

`.bak` 是**坏文件**的副本，不是上一份好数据，别拿它覆盖回去。模板没有版本历史，能救的只有你自己导出过的 JSON：预设页「模板」→「导出所选」拿到的那份，再用「导入模板」灌回去（`src/client/ui/template-dialog.ts`）。这条链路只是读代码得出的，**未在真实宿主上跑过**。

**Result:** 导入成功后预设页的「模板」列表里能看到它们；列表仍空说明那份文件已经按空表重建，只能重新导入或重新存。

会话日志那条按第 2 段走：先整份备份日志文件，再走宿主的会话修复/清理流程；本仓不提供脚本，**未验证**。

回滚不了什么：模板内容没有历史版本，`.bak` 只用于取证，丢掉的模板只能重新导入或重新存；会话日志里被删掉的记录也回不来——方案可以重新确认（写一条新记录），旧修订号不会恢复。

## 版本与兼容

| 项 | 值 | 出处 |
| --- | --- | --- |
| 插件版本 | 0.3.4 | `package.json:3` |
| 打包产物 | `dsh-workset-0.3.4.tgz` | `npm pack`（name + version） |
| 宿主插件线 | `0.3` | `package.json` `pluginKit.dshLine` |
| `engines.dsh` | 未声明，不做安装门禁 | `package.json` |
| 宿主依赖基线 | `@deepseek-ai/dsh-*` `0.3.0-rc.2`、`cordis ~4.2.0` | `package.json` devDependencies |
| 构建工具包 | vendored `dsh-plugin-kit 0.5.0`（`vendor/dsh-plugin-kit-0.5.0.tgz`） | `package.json` devDependencies |
| Node | `^24.22.3 \|\| >=26.13.1` | `package.json` `engines.node` |
| 许可 | Apache-2.0 | `package.json` / `LICENSE` |

兼容声明只覆盖到「能加载、能读写方案、页面能注册」这一层。宿主侧 `inject` 里含 `connection.authentication`（`src/index.ts:20`）；这是宿主认证子服务，若目标宿主不提供它，按 cordis 的注入规则整个宿主半区不会激活，表现就是全部路由 404（**判断，未在真实宿主上逐版本实测**）。相邻插件的同一条经验写在 `dsh-api-workbench` 的 `AGENTS.md` 里，可作参照。

本轮只在这台沙箱里验证了类型与测试（见[开发与测试](#开发与测试)），**没有在真实 DSH 宿主机上装过**。

## 能力边界

- **没有业务执行工具。** 全插件只有一个只读工具 `workset_status`（返回就绪状态与版本，`src/index.ts:99-103`），其余能力都是页面路由、提示词段与 guard。
- **不存凭证。** 不读不改插件自己的连接配置；环境确认条只收业务参数。
- **不改工具定义。** 决策提示只能进系统提示词段，工具描述在调用开始时已被捕获（`src/workset/prompt.ts:1-7`）。
- **界面只有中文。** 客户端没有接 `ctx.locale`，页面文案全是中文硬编码（实测：`src/client` 里没有 locale 调用）。英文 README 里保留中文按钮名并给英文释义，是为了让你对得上屏幕。
- **不是配置中心。** 环境列表来自本会话观察到的执行环境，不是一份可编辑的环境清单；跨会话共享只有模板（按项目目录）。
- **没有截图。** 本仓不含真实宿主截图，上面的界面描述全部来自源码；`design-verify/` 里的是设计渲染图，不是实机截图，不要当验收证据用。
- **当前仅 SVG 图标。** 仓内只有 `icon.svg`（623 字节）；市场卡片常用的 180×180 位图 `icon-180.png` 本轮未生成，`package.json` 也没有写 `icon` 字段。
- **不保证拦住一切。** guard 出错时降级放行（见[权限与边界](#权限与边界)）；`open` 方案（不是从预设页确认的）只核对环境与参数，不核对插件范围。

## 开发与测试

命令都在 `package.json` 的 `scripts` 里。前置：Node 24（`engines.node`）；仓内已 vendored `dsh-plugin-kit`，不联网装私有包。

| 命令 | 作用 | 本轮结果 |
| --- | --- | --- |
| `npm install` | 装依赖（含 vendored kit） | `NOT_RUN`：沙箱内 `node_modules` 已存在，未重跑 |
| `npx tsc --noEmit --pretty false` | 类型检查（等价 `npm run typecheck`） | **PASS**：exit 0，无输出 |
| `npm test` | 16 个测试文件，218 个用例 | **PASS**：`# pass 218` `# fail 0`，exit 0（Node v22.23.4） |
| `npm run build` | `scripts/build.mjs`（tsdown）+ `tsc -p tsconfig.build.json` | `NOT_RUN` |
| `npm run check` | `typecheck` + `test` + `build` | `NOT_RUN`：build 段未执行 |
| `npm pack` | 先跑 `prepack`（= `npm run build`）再打包 | `NOT_RUN`：需要先跑 build |

本轮只在 Node v22.23.4 上跑过（低于 `engines.node` 声明的下限），`npm test` 与 `tsc` 都通过，但**这不代表构建与打包也能过**——`npm run build` 与 `npm pack` 未执行。

`test/*.test.mjs` 覆盖的重点：方案记录读写与坏 payload 降级（`plugin-record`、`host`）、guard 三层核对（`host`）、预设页交互与选择（`plan-page`、`plan-selection`）、记录页增量与过滤（`record-delta`、`record-filter`）、报告与模板（`report`、`templates`、`template-store`）、环境确认（`env-offer`、`env-ui`）、页面渲染与无障碍属性（`ui-render`）。

## 文档索引

`docs/` 属于源码仓，**不随 npm 包分发**（`package.json` 的 `files` 不含 `docs`）。所以下面只给路径，不做成链接——装了 tgz 的读者手里没有这些文件，去源码仓看；只想把插件跑起来的话，这份 README 足够。

- `docs/host-contract.md`（源码仓）：宿主侧接口契约——记录形状、20 条 `/plugins/workset/*` 路由、错误码。要改后端先看它。
- `docs/接入说明文档.md`（源码仓）：**插件作者**接入工作集的唯一文档——注册条目、声明字段、声明 `arg` 被 guard 核对。
- `docs/ui-conformance.md`（源码仓）：前端与设计基线的逐条对照，含三处有意偏离。
- `docs/conformance-host.md`、`docs/conformance-frontend.md`（源码仓）：2026-12 的静态符合性比对，带日期，**不代表当前行为**。
- `docs/code-review.md`、`docs/design-gap-plan.md`、`docs/plan-option-1.md`、`docs/plan-option-2.md`（源码仓）：改造期的评审与方案记录，带日期，**不代表当前行为**。
- `docs/tree-multi-select-field.md`、`docs/plugin-environment-fields.md`（源码仓）：历史字段文档，已并入接入说明。
- `design-verify/`：设计渲染图与验证证据，不是实机截图，也不参与构建与打包。

## 许可证

[Apache-2.0](LICENSE) © 2026 刘帅卓。第三方组件与品牌图形见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；商标不在本许可范围内。
