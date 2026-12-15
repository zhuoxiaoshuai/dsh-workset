# 树形多选字段怎么接（插件开发版）

> 2026-12-14 起工作集已移除目标/实例概念，本文为当时记录；文中 `context.instances`、目标绑定等表述已不适用，接法以 [plugin-environment-fields.md](./plugin-environment-fields.md) 为准。

> 本文档已被 [plugin-environment-fields.md](./plugin-environment-fields.md) 取代，保留作历史设计记录；以下硬数字与行为口径以新文档为准。

这份文档给要往工作集里加「树形多选」字段的插件开发看。只讲三件事：插件要给什么、工作集什么时候来拿、拿到的值长什么样。

先说结论：



1. 字段声明写在插件里。选项有两种给法，**选一种就行，不是两种都写**。

2. 如果你已经有查询能力（插件自己有工具、接口、库能列出选项），**用函数，不要再把数据塞进声明**。数据由工作集在用到时来问。

3. 只有纯固定码值，才考虑直接把数组写进声明。这是省事的可选项，不是必须。

4. 选中的值始终是扁平字符串数组，不是嵌套对象。

如果你只想赶紧接上：`type` 写 `tree-multi-select`，`options` 写一个 async 函数，函数里看 `context.instances`，返回 `[{ value, label, children }]`。剩下的工作集处理。

## 1. 选项怎么给：二选一

`options` 只有两种合法写法，同一个字段只能占一种：



```
// A. 现查（推荐，尤其是能查的时候）
options: async context => [ ... ]

// B. 写死（可选，只是省一次查询）
options: [ ... ]
```

选哪个，按这个顺序判断：



| 你的情况                     | 写哪种                         | 要不要传数据               |
| ------------------------ | --------------------------- | -------------------- |
| 插件自己能查（有工具、接口、库、MCP 清单）  | A 函数                        | **不传**。传了就是两份数据，会不一致 |
| 数据会变（连接、库表、用户资源）         | A 函数                        | **不传**               |
| 纯固定枚举，一辈子不变（环境、权限点、固定模式） | B 数组，或 A 里直接 `return FIXED` | 可以传；也可以包成函数统一走查询     |
| 固定枚举，但将来可能变成可配置          | A 函数，先 `return FIXED`       | 不传。以后改成真查询只动函数体      |

一句话：**能查就别传，没得查才写死。** 写死不是推荐做法，只是没查询能力时的兜底。

两种写法的实际差别：



|         | A 现查            | B 写死           |
| ------- | --------------- | -------------- |
| 注册时给什么  | 一个函数，留在插件这边     | 一个数组，随声明交出去    |
| 数据什么时候到 | 字段显示、换目标、点刷新时才取 | 注册时就到了         |
| 数据变了    | 点「刷新」           | 改代码、重装插件       |
| 页面上     | 有「刷新」，有加载和失败态   | 没有刷新，直接渲染      |
| 取数失败    | 页面报错，可重试        | 注册时就定了，没有运行时失败 |
| 适合      | 连接、库表、MCP 清单    | 环境、权限点这类码值     |

现查的完整链路，按顺序看：



1. 插件注册时，只把字段声明交给工作集。`options` 如果是个函数，它留在插件这边，不会变成 JSON 传出去。

2. 工作集拉取插件声明（`GET /plugins/workset/catalog`）时，这个字段的 `options` 会消失，只剩一个 `dynamicOptions: true` 的标记。标记是工作集加的，插件不用自己写。

3. 页面看到这个标记，知道要现查；把插件名、字段 key、当前选中的目标一起 `POST` 给工作集。

4. 工作集调用插件给的函数（下面叫 provider），等它返回一棵树。超过 10 秒（`FIELD_OPTIONS_TIMEOUT_MS = 10_000`）、抛错、或者返回的不是数组，页面就显示错误，用户可以点「重试」。

插件不需要自己注册 HTTP 路由，也不用主动调这个接口。页面会带着上下文来查。

写死的字段走另一条路：注册时就带着完整 `options`，页面直接用，不发请求、没有刷新按钮。这条路的唯一理由是「没有可查的地方」或者「不值得为几个常量加一次网络往返」。

## 2. 插件要提供什么

动态字段只需要给一个函数。函数返回一棵树，树的每个节点至少要有 `value` 和 `label`：



```
options: async context => {
  const target = context.instances[0]
  if (target === undefined) return []
  const schemas = await ctx.database.listSchemas(target.id)
  return schemas.map(schema => ({
    value: schema.name,
    label: schema.name,
    children: schema.tables.map(table => ({
      value: table,
      label: table,
    })),
  }))
}
```

函数收到的 `context` 长这样：



```
interface WorksetFieldOption {
  value: string
  label: string
  /** false 表示纯分组：自己不进值，只承载子项。缺省 true。 */
  selectable?: boolean
  /** 只展示不可勾；值仍然合法。缺省 false。 */
  disabled?: boolean
  children?: readonly WorksetFieldOption[]
}

interface WorksetPlanInstance {
  /** 连接/库的标识。 */
  id: string
  /** 这个目标下已经展开的子项，比如库名。 */
  children?: readonly string[]
}

interface WorksetFieldOptionContext {
  plugin: string
  field: string
  /** 用户当前选中的连接/库，可能多个，也可能为空。 */
  instances: readonly WorksetPlanInstance[]
}

type WorksetFieldOptionSource =
  | readonly WorksetFieldOption[]
  | ((context: WorksetFieldOptionContext) =>
       readonly WorksetFieldOption[] | Promise<readonly WorksetFieldOption[]>)
```

几个容易踩的点：



* `value` 是最终写进方案的值，整棵树里不能重复；重复即整批拒绝（`OptionTreeError`），不做部分保留。`label` 是给人看的，不填会退回 `value`。

* `children` 是下一层；层级不设业务上限，读树用栈迭代、不递归。`selectable:false` 的分组节点自己不进值，只承载子项。

* `instances` 可能是空数组，尤其是用户还没选连接的时候。不要直接写 `context.instances[0].id`，先判空。

* 函数里只取数和组装，别顺手改插件状态。取不到就抛错，页面会把错误显示给用户。

工作集做归一化（去空白、收敛值）；重复 value、环、超预算等结构问题整批拒绝，不做静默截断或部分保留。具体限制在下面第 4 节。

## 3. 值是什么

值是扁平的 `string[]`。跟普通的 `multi-select` 完全同形，存进方案、传给工具都是这个形状。

举个具体的例子。树是这样的：



```
库1 (db1)
├── users
└── orders
库2 (db2)
└── logs
```

用户勾了库 1 下面的 users 和 orders（整棵子树都选中），最后收敛为父项，存的是：



```
["db1"]
```

不是嵌套对象。只勾 users，存的是 `["users"]`；部分选中时数组里只会出现被选中的子项。

父项是一个快捷方式。勾父项等于勾整棵子树；整棵子树都选中时，收敛为父项，数组里只保留父项；部分选中时只保留被选子项。`selectable:false` 的分组节点自己不进值，只承载子项。

`default` 和运行时值走同一套清理：去空白、去空串、去重。

`required: true` 只保证这个键存在，空数组也算存在。要「至少选一项」，插件工具自己判。确认时，静态字段的值不在树里会报 `FIELD_OPTION_UNKNOWN`（意思是这个值不在选项树里）；动态字段用最近一次 5 分钟内的查询快照校验，没有快照或过期就跳过，避免误杀刚变化的数据。插件没声明的字段键，确认时会被丢掉。

## 4. 几条硬限制



| 限制                                         | 超了会怎样                       |
| ------------------------------------------ | --------------------------- |
| 一个插件最多 20 个字段                              | 注册时报错，整条注册失败                 |
| 字段 key 同插件内唯一                              | 重复的后一个被丢掉                   |
| `tree-multi-select` / `tree-select` 必须给 `options`，数组或函数二选一 | 都没给，整个字段被丢掉                 |
| 树层级不设上限（栈迭代读树，不递归）                       | 不截断；深树照常渲染                   |
| 单字段选项 2MB（`MAX_OPTION_BYTES`）、10 万节点（`MAX_OPTION_NODES`） | 超限报错，不静默截断                  |
| `value` 全树唯一                               | 重复即整批拒绝（`OptionTreeError`），不做部分保留 |
| 动态字段 10 秒内返回（`FIELD_OPTIONS_TIMEOUT_MS = 10_000`） | 超时判失败，页面报错，可点「重试」          |
| 动态选项只支持 `tree-multi-select` / `tree-select` | 其他类型写函数，字段会被丢掉              |
| 静态字段的 `default` 必须在选项内；`tree-select` 默认值必须是可选叶子 | 普通类型默认值非法只丢该字段；`tree-select` 非叶子默认值按 `OptionTreeError` 整条注册失败 |

字段级错误只丢掉这一个字段，不会让整个插件注册失败；但树结构问题（重复 value、环、超预算）以及 `tree-select` 非叶子默认值按 `OptionTreeError` 整条拒绝。联调时页面看不到字段，先去看 `/catalog` 返回里还有没有这个字段。

选项的 `value` 和 `label` 会发到页面上，别把密钥、内部地址这类东西写进去。

## 5. 刷新和快照

三个时机会查一次：字段第一次显示、用户切换目标、用户点底部的「刷新」。

页面上的展开、半选、清空这些交互，工作集已经做了，插件不用管。

刷新只换选项，**不清空已经选中的值**。如果原来选的表在新树里没有了，字段会标失效（「选项已失效」）并提供「清理」一键移除；面板级「N 项已失效 / 清理失效值」只在有动态字段时出现。

每次查成功，工作集会在内存里留一份 5 分钟的结果快照（就是上次查到的树）。它不是给页面渲染用的，是给确认和提示词用的：



* 确认时拿它校验：值还在不在树里。

* 提示词里把 `value` 换成「库 / 表」的路径，模型才知道 `users` 是哪张表。

* 快照按「插件 + 字段 + 已选目标」分开存，不同连接之间不会串标签。

* 超过 5 分钟，确认时跳过「值必须在树里」的校验，提示词退回原始 `value`。

* 插件重新注册，旧快照清掉。

`expose: 'none'` 的字段不进提示词。树形字段即使写了 `arg`，也不参与执行前的自动参数比对，工具自己要按数组解释。

## 6. 它和「目标」不是一回事

这段容易混。



* **目标&#x20;**`instances`：这次任务在哪个连接 / 库上执行。工作集执行前会核对工具参数，选了 A 连接却传 B，会被拦下。

* **字段&#x20;**`fields`：这次任务操作哪些对象。它进提示词、交给插件工具，AI 可以在里面决定先查哪张表、怎么分批。

目标里的 `children` 是目标本身的子项（比如连接下的库），和字段里的选项树不是同一棵树。目标清单自己也能写 `() => [...]` 懒加载，但那是另一套结构；字段 provider 拿到的 `instances` 只是当前选中的目标。

所以：



* 你要「只允许 AI 连这个库」→ 用目标 `instances`。

* 你只是「建议 AI 默认连这个库，不阻止它连别的」→ 用字段或 `hint`（方案里的决策提示），别用 `instances`。

* 两个都要 → 目标管连接，字段管对象，别在字段里再选一遍连接。

## 7. 接入步骤



1. 升级到 `dsh-plugin-kit` 0.3.4：替换 vendor tgz，更新 `package.json` 的开发依赖，重新安装。如果插件自己维护了 `WorksetFieldLike` 副本（比如 `dsh-database`），把 `type` 加上 `tree-multi-select`，`options` 改成 `readonly WorksetFieldOption[] | WorksetFieldOptionLoader`，否则 TypeScript 会拒绝函数类型的选项。

2. 从 `dsh-plugin-kit/host` 导入 `effectWorksetDeclaration`。需要类型时再导入 `WorksetFieldOption`、`WorksetFieldOptionContext`、`WorksetFieldOptionLoader`、`WorksetFieldValue`。

3. 在插件 `apply` 里声明字段：



```
import { effectWorksetDeclaration } from 'dsh-plugin-kit/host'

effectWorksetDeclaration(ctx, {
  plugin: 'your-plugin',
  group: 'your-group',
  tools: ['your_tool'],
  fields: [
    {
      key: 'tables',
      label: '数据表',
      type: 'tree-multi-select',
      // 动态：字段显示、换目标、点刷新时，工作集来调这个函数
      options: async context => {
        const target = context.instances[0]
        if (target === undefined) return []
        const schemas = await ctx.database.listSchemas(target.id)
        return schemas.map(schema => ({
          value: schema.name,
          label: schema.name,
          children: schema.tables.map(table => ({
            value: table,
            label: table,
          })),
        }))
      },
    },
  ],
}, 'your-plugin.workset')
```



1. provider 里只做取数和组装，不要在 provider 里改插件状态。失败就抛错，页面会把错误显示给用户。`context.instances` 来自前端草稿，服务端不校验归属，provider 要把 id 当作查询键，在自己的权限范围内解析，不要直接拼 SQL 或命令。

2. 工具侧按 `string[]` 接收，自己解释父项 / 子项。执行前再按最新数据校验一次，动态字段的确认校验可能因为快照过期而跳过。

工作集内部用的接口是这样的，插件不用自己实现，也不用主动调。它需要登录态：



```
POST /plugins/workset/field-options
Content-Type: application/json

{
  "plugin": "your-plugin",
  "field": "tables",
  "instances": [{ "id": "conn-1", "children": ["db1"] }]
}
```

成功返回 `{ "options": [...] }`。出错时：参数缺失或字段是静态选项，返回 400；插件或字段没注册，返回 404；取数失败或超时，返回 502。

## 8. 联调清单



* [ ] 有查询能力的字段，声明里只有函数，没有重复的 `options` 数组。

* [ ] 静态字段在声明里带完整 `options`；动态字段只剩 `dynamicOptions: true`。

* [ ] 打开动态字段能自动出树；在数据源里新增一个库 / 表，点「刷新」能看到新节点。

* [ ] 切换目标后，动态字段会按新的 `context.instances` 重新取数。

* [ ] 刷新后已选值还在；删掉一个已选项后，底部出现「N 项不在当前选项」。

* [ ] provider 抛错或超时，页面显示错误并能「重试」，其他字段不受影响。

* [ ] 勾父项会级联全选；子项部分选中时父项半选；勾父项和逐个勾子项得到同一个数组。

* [ ] 确认后存进方案的是一个扁平字符串数组；提示词里显示 `父/子` 路径（有快照时）。

* [ ] 静态字段没有「刷新」按钮；动态字段有。

* [ ] 非树形字段写了 provider，字段被丢掉。

## 9. 现在还做不到的



* 动态选项支持 `tree-multi-select` 与 `tree-select`；`select`、`multi-select` 还是静态选项。以后会补齐，接法不变（`options` 也接受函数），届时同样的树、同样的刷新。

* 静态写法会一直保留，不是过渡方案。固定码值、没有查询接口的字段继续用它，不用为了统一而多绕一次请求。

* 不支持远程搜索、分页，也没有多选数量上限。

* 没有自动轮询。数据变了，要用户点「刷新」或重新打开字段。

* provider 在工作集自己的进程里同步 / 异步调用，超时 10 秒（`FIELD_OPTIONS_TIMEOUT_MS = 10_000`）。慢查询先在插件侧做缓存，或者把返回范围收窄。

* 确认校验和提示词标签依赖 5 分钟快照；过期后确认不校验选项成员，提示词退回原始 `value`。

* 目录很大时，建议拆成「先选连接 / 实例，再选具体对象」，或者只返回当前用户可见的子集；单字段选项受 2MB / 10 万节点预算兜底，超限会报错。