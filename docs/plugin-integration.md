# 插件接入工作集：字段声明与取值

面向写插件的人。照着抄就能接上：注册一个条目 → 声明若干字段 → 用户在工作集里勾选确认 → 值进系统提示词，声明了 `arg` 的字段还会被 guard 核对。

**边界一句话**：连接范围、默认值、业务校验都归插件自己；工作集只负责渲染、收值、把确认后的值写进提示词、核对环境与 `arg`。

---

## 1. 五分钟最小示例

```ts
// 你的插件宿主侧入口（src/index.ts）
import type { Context } from '@deepseek-ai/cordis'

interface WorksetEntriesLike {
  register(declaration: unknown): () => void
}

export function apply(ctx: Context): void {
  ctx.effect(() => {
    const entries = ctx.get('worksetEntries', false) as WorksetEntriesLike | undefined
    if (entries === undefined) return // 没装工作集：静默跳过，不要报错
    return entries.register({
      plugin: 'my-plugin',                 // 稳定 id：方案里按它记取值
      group: '数据',                        // 分组键：数据 / 接口 / 代码与执行 / 工具
      label: '我的插件',                    // 显示名
      order: 50,                           // 同类内排序，越小越靠前
      tools: ['my_query', 'my_export'],    // 本插件贡献的工具名
      fields: [
        {                                  // 普通文本：只进提示词
          key: 'schema',
          label: '默认 Schema',
          type: 'text',
          placeholder: 'public',
        },
        {                                  // 带 arg 的下拉：进提示词 + 被 guard 核对
          key: 'format',
          label: '导出格式',
          type: 'select',
          arg: 'format',
          default: 'csv',
          tools: ['my_export'],            // 只对 my_export 生效
          options: [
            { value: 'csv', label: 'CSV' },
            { value: 'json', label: 'JSON' },
          ],
        },
      ],
    })
  }, 'my-plugin: workset entry')
}
```

`ctx.effect` 返回的 disposer 在插件卸载时注销该条目；同一 `plugin` 重复 `register` 视为**刷新声明**（旧的自动作废），不需要先注销。

---

## 2. 条目注册要填的键

| 键 | 必填 | 说明 |
| --- | --- | --- |
| `plugin` | ✅ | 非空字符串。方案里的稳定键，同一宿主内唯一；guard 靠它找你的声明。 |
| `group` | ✅ | 分组键，取「数据」/「接口」/「代码与执行」/「工具」之一；其它值一律归到「工具」。 |
| `tools` | ✅ | 非空字符串数组，必须是你已注册的工具名。guard 用它反查「这次调用属于哪个插件」。 |
| `label` | — | 显示名。缺省先查内置名表（如 `dsh-database` → 数据库），再回退 `plugin` id。 |
| `category` | — | 左侧分类文案。写纯小写 ASCII（如 `database`）会被当成开发键名忽略，回退成该分组的中文名。 |
| `order` | — | 同类内排序，越小越靠前，缺省 0。 |
| `groups` | — | 字段分组（只影响排版），见 §5。 |
| `fields` | — | 业务字段声明，**最多 20 个**；超出注册即抛 `TypeError`。 |

`tools` 里没有出现的工具名不会被 guard 核对，也不属于这个条目。

> 类型里还留着一个 `validate(id)`，当前版本不调用它——不要把可用性判断放进去。

---

## 3. 字段对象属性表

| 属性 | 必填 | 类型 / 取值 | 默认 | 作用 |
| --- | --- | --- | --- | --- |
| `key` | ✅ | 非空字符串 | — | 方案里的稳定键，同一插件内唯一；提示词、校验、报错都用它定位。 |
| `label` | ✅ | 非空字符串 | — | 控件标签、必填报错与提示词里的称呼。 |
| `type` | ✅ | 见 §4 的 11 种 | — | 控件类型。 |
| `default` | — | 随类型 | 无 | 注册时按类型收敛，形状不对整条字段丢弃。 |
| `required` | — | `boolean` | `false` | 确认时缺失报 `FIELD_REQUIRED`。 |
| `placeholder` | — | 字符串 | 无 | 输入占位；`select` 的占位同时是空选项文案（缺省「请选择」）。 |
| `description` | — | 字符串 | 无 | 控件下方的说明/帮助；**不进提示词**。 |
| `options` | 见 §4 | 数组，或函数（仅两种树类型） | 无 | 选项来源。 |
| `min` / `max` | — | 有限数值 | 无 | 仅 `number`：越界报 `FIELD_INVALID`；`min > max` 注册即抛错。 |
| `maxLength` | — | 正整数 | 无 | 仅 `text` / `textarea`：字符上限。 |
| `pattern` | — | 正则字符串 | 无 | 仅 `text` / `textarea`：注册时做语法检查，非法即抛错。 |
| `order` | — | 数值 | 0 | 字段排序（组内），越小越靠前。 |
| `span` | — | `1` \| `2` | `1` | 只在 `columns: 2` 的组里生效：`2` 跨整行。 |
| `group` | — | `groups[].key` | 无 | 归到哪个组；未写或引用不存在的 key，排到所有组之后平铺。 |
| `section` | — | 字符串 | 无 | 旧版平铺分组标题；条目没声明 `groups` 时才用。 |
| `arg` | — | 字符串 | 无 | 该字段在工具参数里的名字，见 §7。同一插件内不能重复。 |
| `tools` | — | `string[]` | 全部工具 | 该字段只对这些工具生效（提示词标注 + guard 核对都按它过滤）。 |
| `expose` | — | `'prompt'` \| `'none'` | `'prompt'` | `none`：值留在方案里但不进提示词。 |

没有 `step`、没有「范围」类属性：数值精度、步进、连接合法性都由你自己的工具处理。

---

## 4. 11 种格式：最小写法与值形态

| `type` | 值形态 | 最小写法 |
| --- | --- | --- |
| `text` | `string` | `{ key: 'schema', label: 'Schema', type: 'text' }` |
| `textarea` | `string` | `{ key: 'note', label: '备注', type: 'textarea' }` |
| `number` | `number` | `{ key: 'limit', label: '上限', type: 'number', min: 1, max: 10000, default: 200 }` |
| `switch` | `boolean` | `{ key: 'brief', label: '摘要', type: 'switch', default: true }` |
| `select` | `string` | `{ key: 'mode', label: '模式', type: 'select', options: [{ value: 'a', label: 'A' }], default: 'a' }` |
| `multi-select` | `string[]` | `{ key: 'cols', label: '列', type: 'multi-select', options: [{ value: 'id' }] }` |
| `radio` | `string` | `{ key: 'env', label: '环境', type: 'radio', options: [{ value: 'sit', label: 'SIT' }] }` |
| `checkbox` | `string[]` | `{ key: 'flags', label: '开关项', type: 'checkbox', options: [{ value: 'x' }] }` |
| `json` | `string`（JSON 文本） | `{ key: 'filter', label: '过滤', type: 'json' }` |
| `tree-multi-select` | `string[]`（树节点 value） | `{ key: 'tables', label: '表', type: 'tree-multi-select', options: [...] }` |
| `tree-select` | `string`（任意可选节点 value） | `{ key: 'db', label: '库', type: 'tree-select', options: [...] }` |

`select` / `multi-select` / `radio` / `checkbox` / 两种树类型**必须有非空 `options`**，否则注册时抛 `TypeError('workset field <key> needs options')`。

值进入方案后长这样（`fields` 是 `key → 值` 的扁平对象）：

```json
{
  "schema": "public",
  "limit": 200,
  "brief": true,
  "flags": ["x", "y"],
  "tables": ["orders", "order_items"],
  "db": "order_db",
  "filter": "{\"status\":\"paid\"}"
}
```

树节点的写法（`label` 可省，缺省回退 `value`）：

```json
[
  {
    "value": "order_db",
    "label": "订单库",
    "children": [
      { "value": "orders", "label": "orders" },
      { "value": "order_items", "label": "order_items" }
    ]
  },
  { "value": "log_db", "label": "日志库", "children": [] }
]
```

三种节点语义：

- `selectable: false`：纯分组，自己**永不进值**，只承载子项（出现在值里会被判无效）。
- `disabled: true`：只展示不可勾，但值本身合法（例如历史值仍可保留展示）。
- 省略两者：可选、可点。

---

## 5. 分组：`groups` 写法

```json
{
  "groups": [
    { "key": "base", "label": "基础", "description": "常用参数", "order": 10 },
    { "key": "advanced", "label": "高级", "columns": 2, "collapsible": true, "order": 20 }
  ],
  "fields": [
    { "key": "schema", "label": "Schema", "type": "text", "group": "base" },
    { "key": "limit", "label": "上限", "type": "number", "group": "advanced", "span": 1 },
    { "key": "note", "label": "备注", "type": "textarea", "group": "advanced", "span": 2 }
  ]
}
```

- `key` 必填；`label` 省了就不画标题；`description` 画在标题下。
- `order` 排组序（缺省 0）；`columns: 2` 两列网格，其余单列。
- `collapsible: true` 组标题可折叠，**默认展开**。
- 未写 `group` 或引用了不存在的 key 的字段，排在所有分组卡片之后平铺。
- 声明了 `groups` 就不再按 `section` 平铺；脏组（非对象/空 key/重复 key）静默跳过，不影响字段。
- 分组只影响排版：不改变取值与校验；提示词按字段的**声明顺序**输出（不看 `order`）。

---

## 6. 动态选项：`options` 用函数

只有 `tree-multi-select` 与 `tree-select` 允许函数式 `options`；其它类型写函数会在注册时被拒绝（`only supports dynamic options for tree fields`）。

```ts
{
  key: 'tables', label: '表', type: 'tree-multi-select',
  options: async ({ plugin, field }) => {
    // 只拿到「哪个插件、哪个字段」，拿不到用户已填的其它字段；
    // 需要按连接收敛，就把连接做成你自己的状态（或另一条静态/动态字段），不要指望工作集传进来
    return [{ value: 'orders', label: 'orders', children: [] }]
  },
}
```

两条路由（都由页面自动调用，你不用手写请求）：

| 路由 | 用途 | 失败表现 |
| --- | --- | --- |
| `POST /plugins/workset/field-options` | 单个字段：`{ plugin, field }` → `{ options }` | 400 `invalid-input`、404 `PLUGIN_UNKNOWN`、404 `FIELD_UNKNOWN`、400 `FIELD_STATIC`（静态字段）、502 `OPTIONS_UNAVAILABLE`（抛错/超时/返回非数组） |
| `POST /plugins/workset/field-options/batch` | 面板级一次刷新：`{ plugin, fields[] }`（去重后 ≤ 20）→ `{ options, errors }` | 逐字段隔离：单字段错误只进 `errors`，其余照常返回 |

限额（超过就明确报错，绝不静默截断）：

- provider 超时 **10 秒**（`FIELD_OPTIONS_TIMEOUT_MS`）；
- 单字段选项体积 **2MB**（`MAX_OPTION_BYTES`，按 value+label 长度估算）；
- 单字段节点数 **100 000**（`MAX_OPTION_NODES`）；
- 选项快照：TTL **5 分钟**、最多 **8 份**、总 **8MB**，按最旧写入淘汰；快照只用于确认校验与提示词路径。

选项变了，旧值怎么处理：**不自动改值**。页面把「值已不在当前选项集」的字段标成红字「选项已失效」并给一个「清理」按钮（面板级还有「N 项已失效」）；点「清理」才会把该字段置空。确认时后端用最近快照校验，没有快照/已过期就跳过校验，不会误杀刚变化的值。

---

## 7. `arg` 的真正语义

- **不写 `arg`**：值只进提示词（`expose` 默认 `prompt`），模型自己决定怎么用。工作集不会把它塞进工具参数。
- **写了 `arg`**：值进提示词，并且 guard 在每次调用前拿你的方案值和模型**实际传的**参数比对；不一致直接拒绝：

```text
调用「my_export」的「format」是「json」，方案确认的「导出格式」是「csv」。
请按方案参数调用，或回到工作集重新确认。
```

  拒绝信封：`info.code = 'PARAM_MISMATCH'`，`info.name = 'workset'`。

核对规则（照此设计字段）：

- 只核对 `injectedTools` 里的工具（确认那一刻模型可见的工具），其它工具不拦；
- 字段声明了 `tools` 就只对命中的工具核对；
- 只核对**标量**字段：`multi-select` / `tree-multi-select` / `checkbox` / `json` 不参与自动比对；
- 值比较是 `String(expected) !== String(actual)`，`number` 与 `boolean` 按字符串比；
- 模型**没传**该参数就不拦（不是「必须传」）；
- `arg` 同一插件内重复注册即抛 `TypeError('workset field arg duplicated: <arg>')`。

一句话：`arg` 是「核对钩子」的名字，不是「自动填充」的键——别指望模型不传参数也能跑通。

---

## 8. 环境核对（`ENV_MISMATCH`）

方案里带 `environment`：`{ id }`，`id === 'local'` 表示本机。guard 在调用前比对执行环境：

- 方案是本机（`local`）而这次调用被绑定到某个环境 → 拒绝；
- 方案绑定了具体环境（`id` 非 `local`）而实际执行落在别处（含本机）→ 拒绝。

```text
工作集方案绑定的是环境「SIT」（local-sit），但这次调用实际落在「local」。
请切到该环境后重新确认，不要在方案外执行。
```

`info.code = 'ENV_MISMATCH'`。插件侧不需要做任何事——只要别在工具内部悄悄改环境或代跑别的环境。环境核对同样只对 `injectedTools` 生效。

---

## 9. 界面约定（可以依赖的行为）

- **默认全收起**：初始只给根节点；唯一会自动展开的情形是「刚把一个节点勾上」（展开它自己，方便取消子项）。收起不受限，含已选项也能收起；搜索/筛选命中项连同祖先一起显示，不改展开状态。
- **值是点选集合，不收敛**：勾父项只把父项写进值——子项显示上跟随祖先，但仍可单独取消，取消后值变成「父 + 其余子」；取消父项不会带走显式勾过的子项；分组节点（`selectable:false`）点不动、永不进值。
- **单选树**：任意一层都能选（父节点既能展开也能被选中），再点已选中的那一行会取消；只有 `selectable:false` 的分组节点会被判 `FIELD_INVALID`（「选中的节点不可选。」）。
- **已选呈现**：多选用 chips，超过 12 个先折叠成「还有 N 项」，点开看全部（没有硬上限，也没有 20 条截断）；单值显示一个可清空的 chip。
- **提示词里的树值**按「库/表」路径输出，最多列 20 项（数组本身仍完整进方案）。

---

## 10. 常见错误与自检

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 注册直接抛 `TypeError`，说字段类型不支持 / 缺 options / 缺 label | 单个字段形状有问题 | 注册时**只有树结构错误整批拒绝**，其余单字段错误会被静默丢弃——先按 §3 对照 |
| 字段根本没出现在页面上 | 单字段被静默丢弃，或条目没注册成功 | `GET /plugins/workset/catalog` 看该 plugin 的 `fields` 是否在 |
| 报 `选项 value 重复：<value>` / `选项里存在循环引用或重复引用` / 超 2MB、超 10 万节点 | 树自身不合法 | **整批拒绝**（含 `tree-select` 默认值不可选）；先在插件侧收敛数据 |
| `workset field arg duplicated: <arg>` | 两个字段用了同一个 `arg` | 换名字；`arg` 是参数名不是标签 |
| `default is not in options` / `default is not a selectable node` | 默认值不在选项里（或指向分组节点） | 改默认值或选项；`tree-select` 的这条和树结构错误一样是**整批拒绝** |
| 确认时报 400 `FIELD_REQUIRED` / `FIELD_INVALID` / `FIELD_OPTION_UNKNOWN` | 必填缺失、类型/上下限/正则不符、选项不在允许集合 | 报错文案带 `label`，按条修 |
| 调用被 guard 拦下，code `PARAM_MISMATCH` | 模型传的参数与方案值不一致 | 要么按提示词值调用，要么回到工作集重新确认 |
| 调用被 guard 拦下，code `ENV_MISMATCH` | 执行环境与方案绑定不符 | 切换环境后重新确认 |
| 改了 `key` 后老值消失 | 确认时未知键会被丢弃 | 改 key 就等于作废旧值，必要时给新字段一个 `default` |

自检清单：

1. `GET /plugins/workset/catalog`：条目在、`tools` 对、`fields` 数量与 `key/label/type` 符合预期。
2. 页面「业务参数」区能渲染出全部字段，没有红字「选项已失效」。
3. 确认方案后，系统提示词里出现「业务参数（用户已确认…）」段，值和你填的一致（`expose: 'none'` 的除外）。
4. 故意用不同参数调一次带 `arg` 的工具，确认能被 `PARAM_MISMATCH` 拦下——拦不住说明 `arg`、`tools` 或 `injectedTools` 有一处没对上。
5. 换环境再调一次，确认 `ENV_MISMATCH` 生效。