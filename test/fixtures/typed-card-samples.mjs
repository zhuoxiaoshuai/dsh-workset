/**
 * 六插件 typed card 样例：结果正文来自真实会话日志，meta 为该插件
 * `presentationMeta` 会保留的稳定字段；view 是对应的 `presentResult` 投影。
 *
 * 数据库与代码搜索的旧会话未落 meta，这里按它们各自的 `presentationMeta`
 * 规则从真实回执重建最小 meta，避免为了测试伪造整段结果。
 */
export const TYPED_CARD_SAMPLES = [
  {
    plugin: 'dsh-database',
    label: '数据库',
    group: 'data',
    tool: 'database_query_readonly',
    args: {
      connectionId: 'eaa8e9b1-2e35-4f71-bbf1-78a9d5a2a658',
      generation: 'd4a78ae5-4785-4cd0-ac9a-277273c68197',
      schema: 'XIE_CHENG',
      sql: 'SELECT COUNT(*) AS total_rows FROM bookings'
    },
    content: JSON.stringify({
      ok: true,
      executionId: '5f49259d-f8fa-47d0-bf48-84a478351e90',
      columns: ['total_rows'],
      rowCount: 1,
      truncated: false,
      elapsedMs: 93,
      redaction: ['omit']
    }),
    meta: {
      ok: true,
      columns: ['total_rows'],
      rowCount: 1,
      elapsedMs: 93,
      redacted: true,
      executionId: '5f49259d-f8fa-47d0-bf48-84a478351e90'
    },
    view: { card: 'generic', title: '1 行 · 已脱敏 · 93ms' },
    uiText: 'total_rows'
  },
  {
    plugin: 'dsh-api-workbench',
    label: '接口调试',
    group: 'api',
    tool: 'api_run',
    args: {
      from: 'req_mxdhdh3i_d182f523-2dd4-444d-ba46-e054463d10b2',
      environment: 'sit',
      taskId: 'task_mxdhdshc',
      session: 'sit-demo',
      expect: { status: 200 },
      timeoutMs: 20000
    },
    content: JSON.stringify({
      ok: true,
      taskId: 'task_mxdhdshc',
      attempt: {
        target: 'http://127.0.0.1:8088/login',
        sent: true,
        layer: 'upstream',
        digest: '820b5730207107bc',
        bytes: 41,
        preview: '{\n  "user": "demo",\n  "pass": "demo123"\n}'
      },
      verdict: 'pass',
      checks: [{ name: 'status', expected: 200, actual: 200, pass: true }],
      run: {
        runId: 'run-mxdhdi3v-17eui8',
        taskId: 'task_mxdhdshc',
        method: 'POST',
        retryable: false,
        status: 200,
        statusText: 'OK',
        durationMs: 3,
        headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': '117' },
        preview: '{"code": 0, "msg": "ok", "env": "sit", "accessToken": "***", "token": "***", "expiresIn": 7200}',
        truncated: false,
        sizeBytes: 117
      }
    }),
    meta: {
      ok: true,
      method: 'POST',
      url: 'http://127.0.0.1:8088/login',
      status: 200,
      durationMs: 3,
      verdict: 'pass'
    },
    view: { card: 'generic', title: 'POST http://127.0.0.1:8088/login · 200 · 3ms · pass' },
    uiText: 'task_mxdhdshc'
  },
  {
    plugin: 'dsh-remote-exec',
    label: '远程执行',
    group: 'terminal',
    tool: 'remote_exec',
    args: {
      purpose: '查看测试终端根目录文件',
      service: 'ssh-3f464912-bd8c-4b42-9c8d-52b68d3d89c7',
      command: 'ls -la /'
    },
    content: JSON.stringify({
      serviceId: 'ssh-3f464912-bd8c-4b42-9c8d-52b68d3d89c7',
      ok: true,
      sent: true,
      layer: 'upstream',
      exitCode: 0,
      output: 'total 80\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 .\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 ..\n-rwxr-xr-x    1 root     root             0 Oct 21 03:36 .dockerenv\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 bin\ndrwxr-xr-x    5 root     root           340 Dec  2 04:54 dev',
      truncated: false,
      outcome: 'succeeded',
      runId: 'a2f8b682-e237-498b-a3a4-e52483bc2af4',
      taskId: 'task-20261203-89447ef8'
    }),
    meta: {
      ok: true,
      output: 'total 80\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 .\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 ..\n-rwxr-xr-x    1 root     root             0 Oct 21 03:36 .dockerenv\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 bin\ndrwxr-xr-x    5 root     root           340 Dec  2 04:54 dev',
      exitCode: 0
    },
    callView: { card: 'terminal', title: 'ls -la /' },
    view: {
      card: 'terminal',
      output: 'total 80\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 .\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 ..\n-rwxr-xr-x    1 root     root             0 Oct 21 03:36 .dockerenv\ndrwxr-xr-x    1 root     root          4096 Oct 21 03:36 bin\ndrwxr-xr-x    5 root     root           340 Dec  2 04:54 dev',
      exitCode: 0
    },
    uiText: 'total 80'
  },
  {
    plugin: 'dsh-code-search',
    label: '代码搜索',
    group: 'code',
    tool: 'code_search',
    args: { query: 'README', limit: 5 },
    content: JSON.stringify({
      status: 'READY',
      truncated: true,
      matches: [
        { path: 'README.md', line: 1, preview: 'README.md' },
        { path: 'README.en.md', line: 1, preview: 'README.en.md' },
        { path: 'web/README.md', line: 1, preview: 'web/README.md' },
        { path: 'website/README.md', line: 1, preview: 'website/README.md' },
        { path: 'packaging/homebrew/README.md', line: 1, preview: 'packaging/homebrew/README.md' }
      ]
    }),
    meta: { status: 'READY', refCount: 5 },
    view: { card: 'generic', title: 'READY' },
    uiText: 'README.en.md'
  },
  {
    plugin: 'dsh-visualization',
    label: '可视化',
    group: 'visual',
    tool: 'visualize',
    args: {
      type: 'mermaid',
      title: '本次会话执行流程：环境搭建 → 登录 → 订单列表 → 批量 → 改参',
      description: '按时间顺序还原整个会话。',
      source: 'flowchart TD\\n    A([需求]) --> B[建环境]'
    },
    content: 'Visualization rendered (2079 bytes). Task: task-20261208-6b36830d.',
    meta: { kind: 'mermaid', bytes: 2079, taskId: 'task-20261208-6b36830d' },
    view: { card: 'generic', title: 'mermaid · 2079 字节' },
    uiText: 'Visualization rendered'
  },
  {
    plugin: 'dsh-tool-search',
    label: '工具检索',
    group: 'tool',
    tool: 'tool_search',
    args: { query: 'create collection folder 集合' },
    content: JSON.stringify({
      found: true,
      weak: false,
      matches: [
        { name: 'collection_delete', description: '删除集合', score: 20, weak: false },
        { name: 'create_goal', description: 'Create a persisted goal', score: 19, weak: false },
        { name: 'schedule_create', description: 'Create a scheduled task', score: 11, weak: false },
        { name: 'collection_create', description: '创建集合', score: 11, weak: false },
        { name: 'folder_create', description: '创建文件夹', score: 10, weak: false }
      ],
      mode: 'keyword'
    }),
    meta: { found: true, count: 5, mode: 'keyword' },
    view: { card: 'generic', title: '找到 5 个工具' },
    uiText: 'collection_delete'
  }
]
