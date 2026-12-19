# Workset (dsh-workset)

For people running tasks against external systems with DSH: agree on *which plugins, which environment, which business parameters* as a plan before anything runs, have later tool calls checked against that plan, then read back — per round — what was actually called and whether it stayed inside the plan, and export that as Markdown / JSON.

The plugin executes no business logic. It does two things: **ask the plan clearly** (a system-prompt section plus a pre-execution guard) and **lay the run open** (session log → step and call views).

![version](https://img.shields.io/badge/version-0.3.4-blue)
![license](https://img.shields.io/badge/license-Apache--2.0-green)
![platform](https://img.shields.io/badge/platform-DSH%20conversation%20tab-lightgrey)
![node](https://img.shields.io/badge/node-%5E24.22.3%20%7C%7C%20%3E%3D26.13.1-brightgreen)

[中文](README.md) | English

## Contents

- [Why use it](#why-use-it)
- [Install](#install)
- [Fastest three steps](#fastest-three-steps)
- [First use](#first-use)
- [The two views](#the-two-views)
- [Where data lives](#where-data-lives)
- [Permissions and boundaries](#permissions-and-boundaries)
- [Troubleshooting](#troubleshooting)
- [Emergency paths](#emergency-paths)
- [Versions and compatibility](#versions-and-compatibility)
- [Known boundaries](#known-boundaries)
- [Development and testing](#development-and-testing)
- [Docs](#docs)
- [License](#license)

## Why use it

**1. Parameters are guessed, or confirmed**

Without it: the model picks the database, the tables and the endpoint by itself, you answer the same question every round, and the constraint you typed two messages ago has already fallen out of context.

With it: drag the plugins onto the canvas in the 预设 (preset) page, fill in the business parameters and the decision hint once, press 确认并开始 (confirm and start). Confirmed values go into the system-prompt section (`src/workset/prompt.ts:78`) and into the session log; confirming an identical plan again writes no new record (`src/workset/routes.ts:93`).

**2. Out-of-plan calls are discovered afterwards**

Without it: the plan lives on a sticky note; you find out the model hit another database when something throws.

With it: `ctx.tools.guard()` checks three layers before a tool runs — plan scope, execution environment, declared business parameters — and refuses on mismatch with `PLAN_SCOPE` / `ENV_MISMATCH` / `PARAM_MISMATCH` / `PARAM_MISSING` (`src/workset/guard.ts:16`). The reason goes back into the conversation and shows up as a blocked block in the record page.

**3. You cannot tell what happened**

Without it: scroll back through the transcript and eyeball which step called what and how often it failed.

With it: the record page splits one round into steps and calls (status, duration, usage, block code), the coverage bar reads `方案覆盖 3/4 · 未调用：… · 方案外 1 个来源 / 2 次` (plan coverage 3/4, not called, out-of-plan sources/calls), and the whole round exports to Markdown or JSON (`src/workset/report.ts`).

## Install

Prerequisites:

| Item | Requirement | Source |
| --- | --- | --- |
| DSH host | **≥ `0.3.0-rc.2`**. Since 0.3 the host moved plugin-record handling into `@deepseek-ai/dsh-session-store`, so writing a plan goes through its `appendPluginRecord`; the dev dependencies here pin exactly that version | `package.json` devDependencies; `src/workset/plugin-record.ts:14` |
| Host slots/services (client) | client inject `slots` / `sessions` / `uiSession` | `src/client/index.ts:10` |
| Host services (backend) | `connection`, `connection.authentication`, `webServer`, `sessions`, `tools`, `systemPrompt` | `src/index.ts:20` |
| Node | `^24.22.3 \|\| >=26.13.1` (build only; install does not check it) | `package.json` `engines.node` |
| Host version gate | no `engines.dsh`, so install and startup are never rejected by a version range | `package.json` |

What a host below that version looks like, how to tell, and how to recover is only in [Emergency paths](#emergency-paths) item 2; read that before upgrading a host on a machine with sessions you care about.

How the two options divide the work: option two builds a tgz from source, option one installs an existing tgz. **This repo ships no tgz**, so the package in option one comes from exactly two places — the `npm pack` output of option two, or whoever handed you a build.

`--profile desktop` means the desktop app. DSH keeps the desktop app and the web host in two separate profiles: a plugin installed into `web` never appears in the desktop app, and `dsh plugin --profile desktop list` will not show it either. On a web host, swap `desktop` for `web` in every `dsh plugin` command below.

Option one, install from a tgz you already have:

```sh
dsh plugin --profile desktop add ./dsh-workset-0.3.4.tgz
```

`# NOT_RUN: no dsh CLI in this sandbox (command -v dsh exits 1); never executed against a real host`

**Result:** exit code 0; after restarting DSH the tab strip at the top of the conversation area shows 工作集 (Workset) — if not, see [Emergency paths](#emergency-paths) item 1.

Option two, source all the way to a tgz, then install (needs Node 24; `engines.node` is `^24.22.3 || >=26.13.1`):

```sh
git clone https://github.com/zhuoxiaoshuai/dsh-workset.git
cd dsh-workset
npm install
npm run build
npm pack                 # 产出 dsh-workset-0.3.4.tgz
dsh plugin --profile desktop add ./dsh-workset-0.3.4.tgz
```

`# NOT_RUN: the clone URL was reachable on 2026-12-20 (HTTP 200); npm install / npm run build / npm pack and the two dsh lines were not executed this round (no dsh CLI in the sandbox; build writes lib/, this round was read-only)`

**Result:** `npm pack` prints `dsh-workset-0.3.4.tgz` and the file list, and the tgz lands in the repo root (name from `package.json` `name` + `version`, see [Versions and compatibility](#versions-and-compatibility)); the trailing `dsh plugin add` then behaves like option one. `npm pack` runs `prepack` (= `npm run build`) first, so a failing build produces no tgz.

What both options end with: in the conversation tab strip, 工作集 (Workset) is the tab right of 对话 (Conversation); it folds into the trailing `…` menu when the strip is narrow (`src/client/workset-view.ts:47-72`); opening it lands on 执行记录 (record) and, with no calls yet, says `这一轮还没有工具调用`.

Uninstall:

```sh
dsh plugin --profile desktop remove dsh-workset
```

`# NOT_RUN: no dsh CLI; confirm the subcommand with dsh plugin --help`

**Result:** exit code 0 and the tab is gone after restarting DSH. Plan records in the session log are not deleted (uninstall only removes plugin files); reinstalling the same version brings the plan back, based on the reader accepting only `plugin:` records with `ignorable === true` (`src/workset/plugin-record.ts:37-41`) — **never exercised on a real host**.

## Fastest three steps

1. In the conversation tab strip, click 工作集 (Workset) — the tab right of 对话 (Conversation); if it is not visible, open the trailing `…` menu and pick 工作集.

   **Result:** two text tabs appear inside the page — 执行记录 (record) and 预设 (preset) — starting on 执行记录, with the empty state `这一轮还没有工具调用` (no tool calls in this round yet).

2. Switch to 预设 and click a plugin in the 插件目录 (plugin catalog) on the left, or drag it onto the canvas.

   **Result:** a plugin block appears on the canvas, and the 检查器 (inspector) on the right shows its declaration summary, business parameters and decision-hint box; the commit bar stops saying `至少加入 1 个插件后可保存` (add at least one plugin to save) and shows plugin/tool counts.

3. Fill in what needs filling and press 确认并开始 (confirm and start) at the bottom right.

   **Result:** the state chip turns 已确认 (confirmed), a read-only `rev 1` (or higher) appears in the top bar, and the page shows `已确认 · 点顶部「对话」继续`; from this round on the model works inside the plan, and the coverage bar no longer says 未确认方案 (no plan confirmed).

## First use

This is one real sequence, with what you should see after each step.

1. **Look at the environment.** The 环境 (environment) control sits at the right of the preset top bar. When the session has only ever run locally it is a read-only chip `本机（默认）` (local, default); once an external environment has been seen it becomes a dropdown.

   **Result:** if you can pick something other than 本机, some call in this session already landed in another environment (`src/workset/env-offer.ts:228-239`).

2. **Add plugins and write the decision hint.** The 决策提示 (decision hint) box is at the bottom of the inspector, capped at 200 characters; longer text is truncated, not rejected (`src/workset/types.ts:12`).

   **Result:** the box is labelled `模型可见 · 写入会话日志` (visible to the model, written to the session log) — treat it as a reminder that this text enters the system prompt.

3. **Fill in business parameters.** Fields are declared by the plugin (text / number / boolean / select / multi-select / tree-select / tree-multi-select); dropdown and tree values are fetched live and there is a 刷新选项 (refresh options) button next to them (`src/client/ui/plan-inspector.ts:299-304`).

   **Result:** on confirm the values are validated against the current declaration; an invalid bag fails the whole save and the error is shown under the actions (`src/workset/routes.ts:61-80`).

4. **Confirm.** Press 确认并开始; the revision increments. If you edit after confirming, the chip reads 修订未保存 (unsaved revision), the primary button becomes 保存修订 (save revision) and a 放弃修订 (discard revision) button appears.

   **Result:** `rev N` in the top bar changes; once confirmed the primary button degrades to a disabled 已确认 in place, so nothing jumps.

5. **Watch the record while it runs.** Go back to 执行记录; the round dropdown defaults to 最新一轮 (latest round); the flow view lists calls per step, the timeline view is a Gantt; the inspector has four tabs (概览 overview / 参数·输入 args or input / 结果 result / 上下文 context). The page polls for deltas every 500 ms (`src/client/record-page.ts:78`).

   **Result:** new calls appear by themselves; a call stopped by the guard shows status 拦截 (blocked) with its error code.

6. **Wrap up.** From the coverage bar you can 导出 Markdown (export Markdown), 导出 JSON, or 存为模板 (save as template); when the constraints are no longer needed, press 归档方案 (archive plan).

   **Result:** exported files download to your machine (never into the prompt or model context, `src/workset/report.ts:4-5`); archiving switches the prompt section and the guard off immediately, keeping plugins and parameters as a draft you can confirm again.

## The two views

There is a single 工作集 tab; inside it are two views sharing one top bar. **执行记录** is the default, **预设** is the low-frequency configuration page (`src/client/workbench-page.ts:9-12`).

### 预设 (preset — configure the plan)

| Area | What is there | What it does |
| --- | --- | --- |
| Left: plugin catalog | search box `搜索插件或工具`; 已接入插件 (registered plugins) grouped by category; 自动发现工具 (auto-discovered tools) grouped by tool-name prefix | one click or a drag adds a plugin to the plan; clicking an added plugin selects it |
| Middle: canvas | plugin blocks, zoom (适配 / 缩小 / 放大 = fit / out / in), a dashed placeholder at cell n+1 | layout and selection; the placeholder always stays so the next drag has a target |
| Right: inspector | declaration summary (read-only), business parameters, a 执行记录 switch (show in record page), decision hint (model-visible) | everything a human has to type lives here |
| Bottom: commit bar | state chip (未确认 / 已确认 / 修订未保存), plugin and tool counts, 归档方案 / 撤销 (undo) / 放弃修订, and 确认并开始 · 保存修订 · 已确认 | submit the plan |

The top bar also carries 模板 (templates), 保存模板 (save as template) and 环境. When you arrive from the environment confirmation bar, an extra `← 返回对话` (back to conversation) button appears (`src/client/plan-page.ts:897-928`).

Why a plugin shows up in the catalog: it either registered through `worksetEntries` (a real declaration with display name, category and business fields), or it did not register but its tool names carry a namespace prefix (`database_query` → auto-discovered as `database`). Workset's own tools never appear (`src/workset/discover.ts:11-62`).

### 执行记录 (record — read the run back)

| Area | What is there | What it does |
| --- | --- | --- |
| Top bar | view switch (流程 flow / 时序 timeline), round dropdown, 插件 (plugin) filter, 查看全部 / 按预设隐藏 (show all / hide per plan) | change angle, round or source |
| Flow view | step blocks with call rows; each step expands into an in-place Gantt; more than 8 steps fold | see what happened, in order |
| Timeline view | Gantt bars with zoom (适配 / 缩小 / 放大) | see parallelism and where the time went |
| Right: inspector | four tabs: 概览 / 参数 (输入 for steps) / 结果 / 上下文 | raw arguments, result (typed card or raw), context window |
| Coverage bar | `方案覆盖 X/Y · 未调用：… · 方案外 N 个来源 / M 次` plus export Markdown / JSON and 存为模板 | judge whether the run stayed in the plan, and keep the round as evidence |

Records are re-derived from the session log, never stored twice (`src/workset/round.ts:1-9`): steps and calls come from log order, result bodies load lazily by seq, and lists over 200 rows use a virtual list (`src/client/record-page.ts:92`).

## Where data lives

| Data | Location | Lifetime |
| --- | --- | --- |
| Plan (`plugin:workset/plan`) | session log, as a plugin record with `ignorable: true` | persisted with the session, rebuilt from the log after a restart; the highest revision wins (`src/workset/plan-store.ts:1-7`) |
| Archive marker (`plugin:workset/retire`) | same | one record per archive; when the last archive is newer than the last plan, no plan is effective, and revisions are not reset |
| Environment prompt policy (`plugin:workset/env-policy`) | same | remembers "offered / skipped" so the confirmation bar auto-opens at most once per session |
| Templates | `.dsh/workset/templates.json` in the project directory; falls back to `~/.dsh/workset/templates/<sha256>.json` when the project root is not writable | shared by sessions in the same project directory; the fallback location is labelled 不随项目迁移 (not migrated with the project) (`src/workset/template-store.ts:96-105`) |
| Pending environment offer, observed environments | process memory | lost on restart; never written to disk (`src/workset/env-offer.ts:200-207`) |
| Execution records and reports | nothing on disk: derived from the session log, downloaded by the browser only on export | a report is generated only when you press export |

No database, no sidecar service, no cloud sync. Plans and records travel with the session: change host or delete the session and the plan is gone; templates travel with the project directory.

Limits: hint 200 characters; a template holds at most 50 plugins, at most 100 templates exist, names 60 characters and notes 200 (`src/workset/template-store.ts:64-67`); one report holds at most 500 calls, arguments clipped to 500 characters in JSON and 160 in Markdown (`src/workset/report.ts:16-20`).

## Permissions and boundaries

Workset runs no tool and touches no credential. It sits in two places: before a call (guard) and after it (read-only log view).

| Action | Human (page) | AI (model) | Note |
| --- | --- | --- | --- |
| Read catalog and field declarations | yes | no | the catalog serves the page; the model only sees the confirmed prompt section |
| Create and edit a plan | yes, via 确认并开始 / 保存修订 | no | two entries: `POST /plugins/workset/confirm` (explicit confirm / save revision, `src/workset/routes.ts:547-564`) and `POST /plugins/workset/env-offer/decision` with `continue` or `manual` (confirmed straight from the environment bar; both land in `confirmPlan` — `:280-353`, `:338`, `:349`). Templates have their own four routes — `templates/create`, `update`, `import`, `delete` (`:450`, `:472`, `:495`, `:513`) — writing `templates.json` in the project directory. Of the 9 POSTs, archiving is the next row and `field-options` / `field-options/batch` only resolve options without writing; these write routes all take `sessionId`, and all 20 routes are `auth: 'required'` |
| Archive a plan | yes, behind a confirm dialog (`src/client/plan-page.ts:665`) | no | `POST /plugins/workset/retire`, idempotent; archiving stops the prompt section and the guard at once and only a fresh confirm re-enables them — that stop is irreversible, plugins and parameters stay as a draft |
| Call outside the plan | — | refused | only tools injected at confirm time are checked; under a `strict` plan, registered plugins outside the plan are refused too (`src/workset/guard.ts:59-67`, `:162`) |
| Read execution records | yes | only the confirmed plan enters the prompt; call details never do | reports stay out of the prompt (`src/workset/report.ts:4-5`) |
| See request headers | field names and byte counts only | no | values are stripped on the host side, the page never receives them (`src/workset/header.ts:1-6`) |
| Credentials | not collected | not collected | the offer bar states `只收业务参数；凭证请在插件自身设置中配置，不要在此输入密码或 Token` (business parameters only; credentials belong in the plugin's own settings, do not type passwords or tokens here) (`src/client/ui/env-offer-bar.ts:292`) |

**What leaves the machine:** only the business parameters and decision hints you put into the plan. They enter the system-prompt section and travel with the conversation to whatever model service you configured — exactly like text you type into the chat. Workset itself makes no outbound request (`fetch` in `src/` only targets the local `/plugins/workset/*` routes).

**When the outcome is unclear:** a call shown as 拦截 (blocked) with `PLAN_SCOPE` / `ENV_MISMATCH` / `PARAM_MISMATCH` / `PARAM_MISSING` was refused *before* the tool ran — nothing executed, do not read it as success. 失败 (failed) means the tool itself errored and the guard let it through. In both cases open the inspector first (概览 for status, 参数 for what was actually passed), then either fix the plan and re-confirm or fix the task.

**Where the guard stops:** if collection or judging throws, it degrades to allow and logs; it never throws (`src/workset/guard.ts:168-172`). So "not blocked" never proves "inside the plan" — only that none of the three layers found a conflict.

## Troubleshooting

| Symptom | Check first | Then |
| --- | --- | --- |
| No 工作集 tab in the tab strip | strip width, profile | click `…` at the end of the strip in case it folded; then confirm the plugin went into the current profile (`dsh plugin --profile desktop list`, `NOT_RUN`) |
| Tab exists but the page says `取不到方案` / `取数失败` | the status code of `/plugins/workset/state` in devtools | 404 means the host half is not loaded (see [Emergency paths](#emergency-paths) item 2); 401/403 means authentication or origin failed (see item 5) |
| 确认并开始 does nothing | is the canvas empty | with an empty canvas the button is disabled and the commit bar reads `至少加入 1 个插件后可保存`; add a plugin from the catalog first |
| Parameters are filled in but the model still improvises | the decision hint and the state chip | hints longer than 200 characters are truncated; with any state other than 已确认 the prompt section never enters context |
| A call is blocked with `PARAM_MISMATCH` etc. | the 参数 tab in the inspector | the refusal names the expected and actual values; fix the plan and 保存修订, or change the call |
| The record page is empty | round dropdown, plugin filter | pick 最新一轮; if the filter sits on one source press 查看全部; `这一轮的调用都被预设隐藏了` means that plugin has 在记录页显示 turned off |
| The environment confirmation bar never appears | is the tab open, was it offered before | it auto-opens at most once per session (skipping counts), and the backend does not hold a call when the tab is not open (`src/workset/env-offer.ts:368`) |
| Template import fails | file format | it only accepts JSON exported by Workset; at most 50 plugins per template; when the project directory is not writable templates land in the user directory and the page says 不随项目迁移 |

## Emergency paths

**1. Tab does not appear after install**

In order: is the package really in the current profile → was the host restarted → is the tab folded into `…`. Tab registration is `src/client/index.ts:27-51`; auxiliary entries (the environment bar) are wrapped in their own try/catch, so their failure does not remove the tab — "tab present, bar missing" is a different problem, do not mix them.

**Result:** once all three pass, the tab strip shows 工作集, and opening it lands on 执行记录 with the empty state `这一轮还没有工具调用`. Only the profile step needs a command (`dsh plugin --profile desktop list`, **`NOT_RUN`** — not executed against a real host this round, output unverified).

**2. Host too old: the session cannot be read (most important)**

Three symptoms look similar and need different handling:

| Symptom | Meaning | Action |
| --- | --- | --- |
| Tab present, every `/plugins/workset/*` returns 404 or the page never loads | the host half is not active | upgrade the host; this is a loading problem, not a data problem |
| Plan loads, but 确认并开始 errors | host half loaded, writing the record failed | upgrade to the ≥ `0.3.0-rc.2` from [Install](#install); the write path needs `appendPluginRecord` |
| Session listed but opening it shows a blank transcript or a read error | the log holds a `plugin:` record without `ignorable`, which the reader treats as an unknown *required* record and refuses the whole session | follow the recovery order below |

Why the third one exists: the 0.3 host moved plugin-record handling into `dsh-session-store`, and `Session.append` takes no `ignorable` flag — writing `plugin:` events the old way makes `dsh-session-persistence` treat them as unknown and required, and the whole session becomes unreadable (`src/workset/plugin-record.ts:1-11`, `docs/conformance-host.md:76`). Version 0.3.4 writes only through `appendPluginRecord`, whose envelope always carries `ignorable: true`; the plugin cannot change that (`src/workset/plugin-record.ts:44-50`).

How to tell: is the broken session one that predates the plugin install, or one created after? The latter points at the write path; the former is more likely a record written by an older build. Locating that record at the log-file level is not scripted in this repo — **not verified**.

Recovery order:

1. Upgrade the host to ≥ `0.3.0-rc.2` and reopen the session. The read side accepts only records with `ignorable === true` and a type matching `plugin:`; everything else degrades to "no plan" without throwing (`src/workset/plugin-record.ts:37-41`, covered by `test/plugin-record.test.mjs`). Whether that rescues a session the persistence layer already rejected depends on that layer — **not verified**.

   **Result:** when it opens, the transcript is back; if the page says 未确认方案 (no plan confirmed), that record was read as "no plan" — confirm once more, which writes a new record.

2. If it still will not open: back up the whole session log file first, then use the host's own session repair/cleanup path to remove that `plugin:` record. This repo ships no repair script and this path was never exercised (**not verified**).

   **Result:** with exactly one bad record, removing it should let the session open; removing the wrong record loses messages, so back up the whole file first (**not verified**). Where the log file lives is up to the host; this repo does not record that path.

3. Do not downgrade to a build that writes `plugin:` the old way just to make the session open — that only adds another bad record.

**Can old sessions be opened after a downgrade?** Yes. Plugin records carrying `ignorable: true` are designed to be ignored by older readers (`docs/conformance-host.md:80`); after a downgrade you lose the plan (record page and guard go inert) but the transcript stays readable. This rests on the host contract and this repo's read implementation — **never exercised on a real older host**.

**3. Roll back to the previous build**

```sh
dsh plugin --profile desktop remove dsh-workset
dsh plugin --profile desktop add ./dsh-workset-<previous>.tgz
```

`# NOT_RUN: no dsh CLI; this repo keeps no history of packed tgz, so keep the previous npm pack output yourself`

**Result:** after the rollback and a DSH restart the tab is there, the record page no longer sees the newer plan (guard and prompt section are inert on the older build), and the transcript is unaffected.

Two things to know before rolling back: plan records stay in the session log and are invisible to the older build (visible again after re-upgrading), and template files are per project directory in format `version: 1`, which older formats are not accepted into (`src/workset/template-store.ts:111-120`).

**4. Blank page or an endless spinner**

Hard-refresh once first (the page runs in an embedded web view and old bundles get cached). If it is still blank, read the first Console error in devtools: a failure to load through `window.__ModuleLoader__` usually means the client bundle does not match the host, not that the page code broke.

**Result:** after a hard refresh the two 工作集 tabs are back; if Console still reports a `__ModuleLoader__` failure, treat it as a host/bundle mismatch — upgrade or roll back the host, do not edit the page.

**5. Permission refused: the page keeps saying 取数失败 and the API returns 401 / 403**

Symptom: the tab exists but the page says `取数失败` or `取不到方案`, and the status is 401 (or 403), not 404. 404 means the host half is not active and belongs to item 2; 401/403 means the request failed host authentication or origin checks and is handled completely differently.

How to tell: all 20 `/plugins/workset/*` routes declare `auth: 'required'` (`src/workset/routes.ts`; `grep -c "auth: 'required'" src/workset/routes.ts` returns 20). Authentication happens before the handler, so the plugin never sees the request and cannot attach its own code — the page can only show a generic failure, never something like `PLAN_SCOPE`. 401 means no host session came with the request; 403 more likely means the request did not come from the host page at all, for example opening that URL in a system browser (the 403 half follows what the sibling plugin `dsh-api-workbench` recorded about the host fence; not measured in this repo — **a judgement**).

Recover:

1. Reopen the tab inside the DSH panel; do not open `/plugins/workset/*` from an external browser — those routes need a host session that an external browser does not have.
2. If it is still 401, return to a normal login state and reopen the panel; logging in again does not affect existing plans (they live in the session log, not in page memory).
3. Check the plugin is in the current profile: `dsh plugin --profile desktop list` (`NOT_RUN`, not executed this round, output unverified).

**Result:** `/plugins/workset/state` is back to 200, 执行记录 shows `这一轮还没有工具调用` again, and 预设 lists the plugin catalog.

What cannot be rolled back: 401/403 is rejected before the handler, so no plan or template was written — no version rollback is needed and re-logging in cannot lose data. Only step 3 has a command here; the rest is UI.

**6. Data corruption: the template list goes empty, or a session opens blank**

Two symptoms with different causes:

| Symptom | What is broken | Evidence |
| --- | --- | --- |
| The template list on the preset page goes empty; importing a template reports a format error | the template file | `src/workset/template-store.ts:314-325` |
| One session opens with a blank transcript | one bad `plugin:` record in the session log | item 2, third symptom |

Template file locations (`src/workset/template-store.ts:96-105`): `.dsh/workset/templates.json` in the project root; when the project root is not writable it falls back to `~/.dsh/workset/templates/<sha256 of the project path>.json` and the page marks it 不随项目迁移.

How to tell: the template file is parsed as a whole — invalid JSON or a `version` other than `1` degrades the whole file to an empty list, and the bad file is copied to `<name>.bak` next to it as evidence (`src/workset/template-store.ts:314-325`); a single malformed template only drops that one, the rest survive (`src/workset/template-store.ts:149-168`).

Recover (plain shell commands; they touch the template file only, never the session):

```sh
ls -l .dsh/workset/          # project root: check templates.json / templates.json.bak
```

`.bak` is a copy of the **bad** file, not the previous good data — do not copy it back. Templates have no history, so the only real rescue is a JSON you exported yourself: 模板 → 导出所选 on the preset page, then 导入模板 (`src/client/ui/template-dialog.ts`). This chain is read off the code — **never exercised on a real host**.

**Result:** after a successful import the 模板 list on the preset page shows them again; if it stays empty the file was already rebuilt as an empty list, so re-import or save them again.

For the session-log case follow item 2: back up the whole log file, then use the host's session repair/cleanup path; this repo ships no script — **not verified**.

What cannot be rolled back: template content has no version history and `.bak` exists only as evidence, so lost templates must be re-imported or re-saved; a record deleted from the session log does not come back — you can confirm a new plan (which writes a new record), but the old revision number is gone.

## Versions and compatibility

| Item | Value | Source |
| --- | --- | --- |
| Plugin version | 0.3.4 | `package.json:3` |
| Package artifact | `dsh-workset-0.3.4.tgz` | `npm pack` (name + version) |
| Host plugin line | `0.3` | `package.json` `pluginKit.dshLine` |
| `engines.dsh` | not declared, no install gate | `package.json` |
| Host dependency baseline | `@deepseek-ai/dsh-*` `0.3.0-rc.2`, `cordis ~4.2.0` | `package.json` devDependencies |
| Build kit | vendored `dsh-plugin-kit 0.5.0` (`vendor/dsh-plugin-kit-0.5.0.tgz`) | `package.json` devDependencies |
| Node | `^24.22.3 \|\| >=26.13.1` | `package.json` `engines.node` |
| License | Apache-2.0 | `package.json` / `LICENSE` |

The compatibility claim only covers "loads, reads and writes plans, registers the page". The host half injects `connection.authentication` (`src/index.ts:20`); that is a host authentication sub-service, and per cordis injection rules a missing target keeps the whole host half inactive, which surfaces as 404 on every route (**a judgement, not measured per host version here**). The sibling plugin `dsh-api-workbench` records the same experience in its `AGENTS.md` as a reference.

This round only verified types and tests inside one sandbox (see [Development and testing](#development-and-testing)); **the plugin was never installed on a real DSH host**.

## Known boundaries

- **No business tools.** The plugin registers exactly one read-only tool, `workset_status` (ready state and version, `src/index.ts:99-103`); everything else is page routes, prompt sections and the guard.
- **No credential storage.** It never reads or writes a plugin's own connection settings; the offer bar takes business parameters only.
- **No tool-definition editing.** Decision hints can only enter the system-prompt section; tool descriptions are captured when a call starts (`src/workset/prompt.ts:1-7`).
- **Chinese-only UI.** The client never uses `ctx.locale`; every page string is hard-coded Chinese (measured: no locale call in `src/client`). The English README keeps Chinese button names next to an English gloss so you can find them on screen.
- **Not a configuration center.** The environment list comes from what this session has observed, not from an editable inventory; the only cross-session sharing is templates, per project directory.
- **No screenshots.** The repo ships no real-host screenshot; every UI statement above comes from source. Images under `design-verify/` are design renders, not captures from a real host — do not treat them as acceptance evidence.
- **SVG icon only for now.** The repo ships `icon.svg` (623 bytes) and nothing else; the 180×180 `icon-180.png` marketplace cards usually want was not generated this round, and `package.json` has no `icon` field.
- **Not a guarantee that everything is blocked.** The guard degrades to allow when it throws (see [Permissions and boundaries](#permissions-and-boundaries)), and an `open` plan (not confirmed from the preset page) checks environment and parameters only, not plugin scope.

## Development and testing

Every command below exists in `package.json` `scripts`. Prerequisite: Node 24 (`engines.node`); `dsh-plugin-kit` is vendored in-repo, no private registry needed.

| Command | Purpose | This round |
| --- | --- | --- |
| `npm install` | install dependencies (including the vendored kit) | `NOT_RUN`: `node_modules` already present in the sandbox |
| `npx tsc --noEmit --pretty false` | type check (same as `npm run typecheck`) | **PASS**: exit 0, no output |
| `npm test` | 16 test files, 218 cases | **PASS**: `# pass 218` `# fail 0`, exit 0 (Node v22.23.4) |
| `npm run build` | `scripts/build.mjs` (tsdown) + `tsc -p tsconfig.build.json` | `NOT_RUN` |
| `npm run check` | `typecheck` + `test` + `build` | `NOT_RUN`: the build stage was not executed |
| `npm pack` | runs `prepack` (= `npm run build`) then packs | `NOT_RUN`: build must pass first |

Everything above ran on Node v22.23.4, below the declared `engines.node` floor; `npm test` and `tsc` still passed, but that **does not** mean build and pack would — `npm run build` and `npm pack` were not executed.

What `test/*.test.mjs` covers: plan record read/write and bad-payload degradation (`plugin-record`, `host`), the three guard layers (`host`), preset-page interaction and selection (`plan-page`, `plan-selection`), record deltas and filters (`record-delta`, `record-filter`), reports and templates (`report`, `templates`, `template-store`), environment confirmation (`env-offer`, `env-ui`), rendering and ARIA attributes (`ui-render`).

## Docs

`docs/` belongs to the source repo and is **not shipped in the npm package** (`package.json` `files` does not include `docs`). So the entries below are plain paths, not links — a tgz install does not contain these files; read them in the source repo. To just run the plugin, this README is enough.

- `docs/host-contract.md` (source repo): host-side contract — record shapes, the 20 `/plugins/workset/*` routes, error codes. Read it before touching the backend.
- `docs/接入说明文档.md` (source repo): the single document for **plugin authors** wiring into Workset — register an entry, declare fields, declare `arg` so the guard checks it.
- `docs/ui-conformance.md` (source repo): line-by-line comparison against the design baseline, including three deliberate deviations.
- `docs/conformance-host.md`, `docs/conformance-frontend.md` (source repo): dated static conformance reviews from 2026-12; **they do not describe current behaviour**.
- `docs/code-review.md`, `docs/design-gap-plan.md`, `docs/plan-option-1.md`, `docs/plan-option-2.md` (source repo): review and planning records from the rework period, dated, **not current behaviour**.
- `docs/tree-multi-select-field.md`, `docs/plugin-environment-fields.md` (source repo): historical field docs, merged into the integration guide.
- `design-verify/`: design renders and verification evidence — not real-host screenshots, and not part of the build or the package.

## License

[Apache-2.0](LICENSE) © 2026 刘帅卓. Third-party components and brand graphics: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Trademarks are not covered by this license.
