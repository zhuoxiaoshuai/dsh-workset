# 插件业务字段（环境描述）声明指南

## 1. 定位

字段是插件对自身运行环境的描述：这个插件需要用户填哪些业务参数、开关。工作集只做三件事——**渲染声明、取值校验、把确认后的值带进工具参数与系统提示词**；不合成选项、不猜语义、不补默认项。插件自己负责选项从哪来、每个选项代表什么；工作集不认识任何具体插件的业务含义。连接、库等范围选择一律由插件用业务字段表达，工作集不设「目标 / 实例」维度。

## 2. 类型格式矩阵

与 `dsh-plugin-kit` 的 `WorksetFieldType` 同构。值形状统一为 `string | number | boolean | readonly string[]`；`json` 用字符串承载 JSON 文本。

| type | 值形状 | 选项来源 | 是否多值 | 是否树 | 默认值要求 | 校验点 |
| --- | --- | --- | --- | --- | --- | --- |
| `text` | `string` | 无 | 否 | 否 | 任意字符串 | `maxLength` 字符上限、`pattern` 正则 |
| `textarea` | `string` | 无 | 否 | 否 | 任意字符串 | `maxLength`、`pattern` |
| `number` | `number` | 无 | 否 | 否 | 有限数值 | `min` / `max` 上下限 |
| `switch` | `boolean` | 无 | 否 | 否 | 布尔值 | 类型必须为布尔 |
| `select` | `string` | 仅静态数组 | 否 | 否 | 默认值必须在选项内 | 选项存在性，否则 `FIELD_OPTION_UNKNOWN` |
| `multi-select` | `string[]` | 仅静态数组 | 是 | 否 | 默认值每项都在选项内 | 逐项选项存在性 |
| `tree-multi-select` | `string[]` | 静态数组或 provider 函数 | 是 | 是 | 默认值每项都在树内 | 选项存在性；`selectable:false` 分组节点不能进值 |
| `tree-select` | `string` | 静态数组或 provider 函数 | 否 | 是 | 默认值必须是**可选节点**（任意一层） | 不存在 → `FIELD_OPTION_UNKNOWN`；存在但 `selectable:false` → `FIELD_INVALID` |
| `radio` | `string` | 仅静态数组 | 否 | 否 | 默认值必须在选项内 | 选项存在性 |
| `checkbox` | `string[]` | 仅静态数组 | 是 | 否 | 默认值每项都在选项内 | 逐项选项存在性 |
| `json` | `string`（JSON 文本） | 无 | 否 | 否 | 可被 `JSON.stringify` 序列化 | 必须是合法 JSON |

- 动态选项（provider 函数）目前只开放给 `tree-multi-select` 与 `tree-select`；其它类型写函数会在注册时被拒绝。

## 3. 字段声明速查

| 声明项 | 类型 | 说明 |
| --- | --- | --- |
| `key` | `string` | 方案里的稳定键，同一插件内唯一。必填，工具参数默认就用它。 |
| `label` | `string` | 显示名；必填，校验报错与提示词都用它称呼字段。 |
| `type` | 见 §2 | 控件类型。 |
| `description` | `string` | 字段说明；挂到控件的 `aria-describedby`，不进系统提示词。 |
| `placeholder` | `string` | 输入框/下拉的占位文案。 |
| `options` | `Option[]` \| `(context) => Option[] \| Promise<Option[]>` | 静态选项数组，或实时读取函数（仅树类型）。函数收到上下文 `{ plugin, field }`；需要连接范围时，由插件从自己已填的字段值里取，返回选项树。 |
| `default` | `string \| number \| boolean \| string[]` | 默认值，形状随类型；树类型有额外约束（见 §7）。 |
| `required` | `boolean` | 为 `true` 时未填报 `FIELD_REQUIRED`。 |
| `min` / `max` | `number` | 仅 `number`：数值上下限。 |
| `maxLength` | `number` | 仅 `text` / `textarea`：字符上限。 |
| `pattern` | `string` | 仅 `text` / `textarea`：正则，注册时先做语法检查。 |
| `section` | `string` | 旧版平铺分组标题：同组字段连续渲染。与 `group` 并存时以 `group` 为准。 |
| `order` | `number` | 字段在组内的排序，越小越靠前。 |
| `span` | `1 \| 2` | 两列分组布局里占两列。 |
| `arg` | `string` | 绑定到工具参数名；缺省用字段 `key`。同一插件内重复注册即抛错（见 §5）。 |
| `tools` | `string[]` | 字段只对这些工具生效；缺省表示插件全部工具。 |
| `expose` | `'prompt' \| 'none'` | `'prompt'`（默认）：确认后进系统提示词；`'none'`：值只留在方案与工具参数里，**不进提示词**。 |
| `group` | `string` | 引用条目级 `groups[].key`；没写或引用不存在的 key，字段排在所有组之后平铺。 |

## 4. 分组写法

分组只影响排版，不影响取值、校验与提示词。条目级声明 `groups`，字段用 `group` 引用；未引用或引用落空的字段排在所有卡片之后平铺。

```json
{
  "plugin": "dsh-database",
  "group": "data",
  "tools": ["database_query"],
  "groups": [
    { "key": "base", "label": "基础", "description": "连接与模式", "order": 10 },
    { "key": "advanced", "label": "高级", "description": "可选的过滤与排序", "order": 20, "columns": 2, "collapsible": true }
  ],
  "fields": [
    { "key": "conn", "label": "连接", "type": "select", "group": "base", "options": [{ "value": "sit", "label": "SIT" }] },
    { "key": "limit", "label": "行数上限", "type": "number", "group": "advanced" },
    { "key": "note", "label": "备注", "type": "text" }
  ]
}
```

- `order`：组之间排序，越小越靠前；缺省按 0 处理。
- `columns`：`1` 单列（默认），`2` 两列网格。
- `collapsible`：`true` 时组标题可折叠。
- 脏组（非对象、`key` 为空、`key` 重复）静默跳过，不影响其它字段；组内字段仍正常渲染。

## 5. 参数命名与透传

- 不写 `arg`：工具参数名取字段 `key`；写了 `arg`：用 `arg` 覆盖 `key`。
- 同一插件内 `arg` 重复注册即抛 `TypeError('workset field arg duplicated: <arg>')`，避免两个字段互相覆盖同一个工具参数。
- `buildFieldArgs(fields, values)` 按 `arg ?? key` 装配；`undefined`、空串、空数组不写进参数；值原样透传，不做字符串化（`number` 仍是 `number`，`boolean` 仍是 `boolean`，`string[]` 仍是数组）。

### 字段值 → 工具参数对照表

| 字段声明 | 方案值 | 装配出的工具参数 |
| --- | --- | --- |
| `{ key: 'schema', arg: 'schemaName' }` | `'public'` | `{ schemaName: 'public' }` |
| `{ key: 'limit', type: 'number' }` | `200` | `{ limit: 200 }` |
| `{ key: 'brief', type: 'switch' }` | `true` | `{ brief: true }` |
| `{ key: 'tables', type: 'tree-multi-select' }` | `['orders']` | `{ tables: ['orders'] }` |
| `{ key: 'note', type: 'text' }` | `''` | （不写） |
| `{ key: 'tables' }` | `[]` | （不写） |

> `arg` 是装配工具参数时的键；同一插件内 `arg` 重复注册即抛错。其余参数名（工具自己的入参名）由插件侧自行保证不冲突。

## 6. 选项刷新语义

刷新是整套环境刷新：**不改已选值**；只有选项被下架（值已不在当前选项集）时把该字段标失效，并提供一键清理。

失效标记分两层：字段级在控件上方标「选项已失效」并给「清理」；面板级「N 项已失效 / 清理失效值」只在插件声明了动态字段（`options` 是函数或 `dynamicOptions: true`）时出现。纯静态字段的失效只走字段级，不出面板级动作。

### 单字段路由

`POST /plugins/workset/field-options`

- 请求体：`{ plugin: string, field: string }`
- 成功响应：`{ options: WorksetFieldOption[] }`
- provider 结果写入最近一次快照，供确认校验与提示词路径使用。

| 场景 | 状态码 | 错误码 |
| --- | --- | --- |
| 缺 `plugin` / `field` | 400 | `invalid-input` |
| 插件未注册 | 404 | `PLUGIN_UNKNOWN` |
| 字段不存在 | 404 | `FIELD_UNKNOWN` |
| 字段是静态声明 | 400 | `FIELD_STATIC` |
| provider 抛错 / 超时 / 返回非数组 | 502 | `OPTIONS_UNAVAILABLE` |

### 批量路由

`POST /plugins/workset/field-options/batch`

- 请求体：`{ plugin: string, fields: string[] }`
- 成功响应：`{ options: Record<string, WorksetFieldOption[]>, errors: Record<string, string> }`
- 一个字段失败不影响其它字段；失败原因写进 `errors`，成功字段照常写快照。

| 场景 | 状态码 | 错误码 / 文案 |
| --- | --- | --- |
| `plugin` 空、`fields` 非法、去重后 > 20 | 400 | `invalid-input` |
| 插件未注册 | 404 | `PLUGIN_UNKNOWN` |
| 字段不存在 | 200（进 `errors`） | `该插件没有这个字段。` |
| 字段是静态声明 | 200（进 `errors`） | `该字段的选项是静态声明的。` |
| provider 失败 | 200（进 `errors`） | 该字段的错误文案 |

### 快照预算

- TTL：5 分钟；过期后校验按「未知」处理，不误杀刚变化的值。
- 最多留存 8 份快照；总字节预算 8MB；超出按最旧写入淘汰。
- provider 超时上限 10 秒；超时按失败处理。

## 7. 树的四条硬约束

1. **value 全树唯一**：同一字段内 `value` 重复，注册或 resolve 时抛 `OptionTreeError('选项 value 重复：<value>')`，**整批拒绝，不做部分保留**。
2. **迭代读树**：遍历用栈迭代，不递归；层级与节点数不设业务上限。
3. **体积 / 节点兜底**：单字段选项 2MB（`MAX_OPTION_BYTES`）、10 万节点（`MAX_OPTION_NODES`）；超限明确报错，不静默截断。
4. **值不收敛**：值就是用户点过的节点集合；勾父项不影响子项进退值，取消父项不会带走显式勾过的子项。`selectable:false` 的分组节点自己永不进值。

> 除重复 value / 环 / 超预算外，`tree-select` 的默认值不可选（分组节点）也按 `OptionTreeError` 处理：整条注册失败，不会只丢这一个字段。其余类型的默认值非法属于字段级 `TypeError`，只丢弃该字段。

### 单选树「任意一层都可选」

`tree-select` 的值是单个字符串：

- 树里任意一层都能当值：父节点可以展开，也可以直接选中。
- 值不在树里 → `FIELD_OPTION_UNKNOWN`，文案「「{label}」的选项无效。」。
- 值在树里但 `selectable: false` → `FIELD_INVALID`，文案「「{label}」选中的节点不可选。」。
- `default` 指向分组节点时注册抛 `OptionTreeError('workset field <key> default is not a selectable node')`，整条注册失败（与重复 value / 环 / 超预算同类）。
- 动态 `tree-select` 用最近一次快照校验；没有快照就跳过；快照缺失不拦值。

## 8. 五层数据结构

选项从插件声明到工具参数，经过五层归一化；后一层以前一层为唯一事实来源。

1. **`WorksetFieldOption`（插件给的嵌套声明）**

   ```json
   { "value": "orders", "label": "orders", "selectable": true, "disabled": false, "children": [] }
   ```

2. **`WorksetOptionNode`（归一化节点）**：`label` 必填（缺省回退 `value`），带 `parentId`、`depth`、`children`（子节点 value 列表）、`selectable`、`disabled`。

   ```ts
   { value, label, parentId, depth, children: string[], selectable, disabled }
   ```

3. **`OptionIndex`（前序索引）**：`list` 保持前序（父一定在子之前），`byId` 用于 O(1) 回查。

   ```ts
   { list: WorksetOptionNode[], byId: Map<string, WorksetOptionNode> }
   ```

4. **`FlatFieldOption`（展开后的扁平选项）**：`value` / `label` / `path`（从顶层到本项的标签链），供提示词与读屏名使用。

   ```ts
   { value, label, path: string[] }
   ```

5. **方案值 → 工具参数**：方案里存的是 `WorksetFieldValue`（标量或字符串数组），`buildFieldArgs` 按 `arg ?? key` 装配成工具参数，值原样透传。

## 9. 常见坑

- **重复 value**：父子之间、兄弟之间复用同一个 `value` 会整批拒绝；先检查插件侧是否把同名表/库重复挂了多次。
- **超预算**：大树一次性全量推给前端会撞到 2MB / 10 万节点上限；应该用动态 provider 按自己已填的字段值（连接 / 库等）收敛范围。
- **父节点进了 `tree-select` 值**：单选树任意一层都能选，只有 `selectable:false` 的分组节点会被 `FIELD_INVALID` 拦下。
- **动态字段没注册就刷新**：provider 只对树类型开放；静态字段走刷新会进 `errors`（「该字段的选项是静态声明的。」）。
- **`arg` 重复注册**：同一插件内两个字段声明同一个 `arg`，注册即抛 `TypeError('workset field arg duplicated: <arg>')`，避免互相覆盖同一个工具参数。
- **`selectable:false` 节点被当成值**：分组节点只承载子项，出现在多选值里会被判为无效选项。
- **动态字段无快照就校验**：首次加载、快照过期或被淘汰时校验跳过，不会误杀；值是否有效要以刷新后的快照为准。

## 10. 界面约定（记录在案的默认值）

- **展开状态**：默认全收起，初始只显示根节点；唯一会自动展开的情形是「刚把一个节点勾上」——展开它自己，方便顺手取消子项。收起不受限：含已选项的节点也能收起，收起不改值、不放回展开。搜索与筛选视图里命中项连同祖先一起显示，不改动展开状态。
- **勾选语义**：值就是用户点过的节点集合，不做收敛。父项在值里时子项显示为勾上（跟随祖先），但子项仍可单独取消——取消后值变成「父 + 其余子」，父项保持选中；取消父项不会带走显式勾过的子项；分组节点（`selectable:false`）点不动、永不进值。
- **长 label**：行内单行省略，悬停 `title` 与读屏名都给出完整路径（`库 / 表`）；缩进固定每层 8px，不设层级上限。
- **已选呈现**：多选用 chips，超过 12 个先折叠成「还有 N 项」，点开看全部（没有硬上限）；单选显示「已选 {路径}」；两处都有一键清空 / 移除。
- **分组卡片**：描边 + 内边距 + 组标题 + 组说明；`columns: 2` 为两列网格，`span: 2` 跨整行；`collapsible` 默认展开。
- **刷新入口**：字段级「刷新」用于单个动态字段；面板级「刷新选项」一次刷新该插件全部动态字段（走批量路由，少一次往返）。
