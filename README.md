# 工作集（dsh-workset）

DSH 右侧栏插件，给需要把一次任务限定在指定插件、实例和环境里的人用：先在「预设」里把范围确认成一份方案，执行时越界的调用会被拦下。

方案以 `plugin:workset/plan` 写进会话日志，「执行记录」从日志重算出每一轮、每一步和每次调用，事后按方案回看。

## 安装

前置条件：

- Node `^22.19.0 || >=24.0.0`，以 [package.json](package.json) 的 `engines` 为准
- DSH 宿主 0.2.2 及以上。插件注入了 `uiSession`，更早的宿主没有这个服务，插件会停在 pending
- 一个能执行 `dsh` 的终端；桌面版从托盘打开 **DSH 终端**

在仓库目录构建并打包：

```sh
npm install
npm run check
npm pack
```

`npm run check` 依次做类型检查、测试、构建和产物契约校验，构建阶段会打印 `DSH spec conformance OK`。没有这一行说明产物没过校验，不要拿这份产物去安装。

`npm pack` 产出的文件名带当前版本号，安装时用实际输出：

```sh
dsh plugin --profile web add ./dsh-workset-<版本>.tgz
```

装完重启对应的 profile。会话右侧栏出现「工作集」页签，点开默认是「执行记录」，切到「预设」能在目录里看到已注册的插件，说明装载成功。

卸载：

```sh
dsh plugin --profile web remove dsh-workset
```

## 首次使用

1. 打开会话右侧栏的「工作集」，切到「预设」。
2. 从左栏目录把插件拖到画布。单击目录行只会预览和选中，不会加入方案。
3. 在检查器里给插件绑目标实例、填决策提示，并决定它是否出现在「执行记录」。
4. 点「确认并开始」。状态从「未确认」变成「已确认」，修订号加一。之后再改会出现「修订未保存」，点「保存修订」才生效，点「放弃修订」回到上一版。
5. 切回「执行记录」：顶部切轮次和「流程／时序」视图，点步骤或调用，在检查器里看输入、结果、上下文，以及调用发生时的方案快照。

确认后系统提示词里会多一段 `plugin:workset`，写明本次允许的工具、目标和提示。模型看到的是这段文本，工具描述在调用开始时就被宿主捕获，页面改不到。

## 能力与边界

| 能做 | 不做 |
| --- | --- |
| 把已注册插件的工具、实例、业务参数和决策提示确认成一份方案，写进会话日志，修订号递增 | 不改工具定义。决策提示只进系统提示词段 |
| 三层一致性 guard：环境不一致、实例不一致、方案要求实例但参数没给，分别以 `ENV_MISMATCH`、`INSTANCE_MISMATCH`、`INSTANCE_UNKNOWN` 拒绝 | 不代理工具执行，不重试写操作，也不替调用方判断业务结果 |
| guard 内部采集或判断失败时降级放行并记日志 | 不在 guard 里抛错：一次异常会拦下全部工具调用 |
| 执行记录页按轮次重算步骤与调用，有流程／时序两种视图、调用详情、失败与被拦下标记 | 不采集请求头字段值。请求头区只有字段名和字节数 |
| 读方案时一律过 `parsePlanData`，只认修订号最大的那条 | 不信任日志里的旧 payload，也不就地改写会话日志 |
| 项目级模板：把当前画布存成模板，套用前做差异校验；同一项目目录的会话共用一份，存在项目根的 `.dsh/workset/templates.json`；项目根不可写时退到用户目录，对话框里标「用户目录（项目不可写）」 | 不跨会话共享方案。方案按会话生效，读取时取修订号最大的那条 |
| 选项提供方接缝 `ctx.worksetEntries.register(...)`；没有注册的插件按工具名命名空间自动归组，一个命名空间一行 | 不伪造未注册插件的声明，也不替它生成实例和业务参数 |
| 一条只读工具 `workset_status`，返回 ready 与插件版本 | 不提供任何写工具 |

环境核对按宿主暴露的执行环境做；当前宿主只提供「本机」，所以「目标环境」只有一个可选项。

## 排障

| 现象 | 处理 |
| --- | --- |
| 目录里没有要用的插件 | 插件没注册 `worksetEntries` 时，目录按工具名第一个 `.` 或 `_` 前的命名空间自动归组；工具在宿主里不可见就不会出现。先确认该插件已装载、工具已注册 |
| 调用被 `ENV_MISMATCH` 拦下 | 方案绑定的环境和这次实际执行环境不一致。切回方案的环境，或重新确认方案 |
| 调用被 `INSTANCE_UNKNOWN` 拦下 | 方案要求某个实例，但这次参数里没有对应字段。补上实例参数，或把该插件从方案里去掉 |
| 执行记录这一轮是空的 | 这一轮还没有工具调用，或预设里关掉了这些插件的记录显示。先确认方案，再在记录页点「查看全部」 |

## 开发与文档

```sh
npm run check          # 类型 + 测试 + 构建 + 产物契约
npm run typecheck
npm test
```

改了 `src/` 就跑 `npm run check`。Host 产物是 ESM，Client 产物是 `window.__ModuleLoader__.load` 的 CJS factory，不要手改 `lib/`。

- 宿主接口契约：[docs/host-contract.md](docs/host-contract.md)
- 页面与设计对照：[docs/ui-conformance.md](docs/ui-conformance.md)
- 前端与宿主一致性：[docs/conformance-frontend.md](docs/conformance-frontend.md)、[docs/conformance-host.md](docs/conformance-host.md)
- 设计差距与计划：[docs/design-gap-plan.md](docs/design-gap-plan.md)

## License

[Apache-2.0](LICENSE) © 2026 刘帅卓。第三方组件与品牌图形见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；商标不在本许可范围内。
