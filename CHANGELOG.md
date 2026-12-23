# Changelog

All notable changes to `dsh-era-harness` are recorded here.

The project is at `0.2.0` (2026-12-23; committed locally, not yet pushed, tagged or published).
The latest public GitHub Release is still `v0.1.2`, distributed as the prebuilt
`dsh-era-harness-0.1.2.tgz`; remote `master` is also at `v0.1.2` until the maintainer pushes.
The npm package is not published yet. The repository was initialized on 2026-12-13.

## Unreleased

### Fixed

- **所有主按钮白底白字**：`styles.ts` 原先用 `--dsw-alias-brand-primary` 配
  `--dsw-alias-label-on-color`，在 dsh 暗色主题下两者都是白色。现主按钮改用
  `--dsw-alias-button-primary-fill` / `--dsw-alias-label-primary-foreground` /
  `--dsw-alias-button-primary-hover`，交互强调改用 `--dsw-alias-state-business-primary`。
- 开发期补丁生成器 `make-dev-patch.mjs` 现替换全部 `dsh-era-harness/tools` 行（原先只替换第一处）。
- 总览页 hero 在右栏纵向 flex 容器中被压缩到只剩 eyebrow 的问题：内容区子项禁止 `flex-shrink`。
- 窄侧栏（容器宽 ≤560px）下右侧 186px 固定导航会挤扁内容：导航改为顶部横向滚动，并收紧内容边距。

### Changed

- **Client UI 重做与信息架构调整**：原「Era 指南」改名为 **「Era 工作台」**，右侧改为五个对等板块
  （总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新）；新增共享 CSS（`ensureEraStyles`）与容器查询，
  窄侧栏自动切为横向导航；专属知识库 / 全局记忆 / 游戏更新补齐步骤卡、适用边界、提示词模板与复制按钮；
  新手引导弹窗、hero 起手区、输入区按钮、插件详情与启用引导条同步视觉更新；指南内功能导览与技能文案同步新名称。
- 指南文章与功能导览文案同步为「Era 工作台」五板块，并修正不实描述：知识库/全局记忆没有可直接列表、
  开关的表单；`era_memory` 只支持 `list` / `add` / `update` / `remove`，没有 `clear`。

### Tests

- `npm run typecheck`：0 错误。
- `npm test`：**430 tests / 425 pass / 5 skipped / 0 fail / 93 suites**（跳过项为 2 条
  `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）。
- `npm run build`：成功，`lib/client.js` 35 modules / 227,820 bytes。
- `npm pack --dry-run`：440 个文件。
- 新增回归测试：主按钮配对使用 host 的 `--dsw-alias-button-primary-fill` /
  `--dsw-alias-label-primary-foreground`；无 `document` 时 `ensureEraStyles()` 安全；
  CSS 含窄侧栏 container query 与 `.era-workspace-content` 子项 `flex-shrink: 0`。
- 隔离 Web（dsh `0.3.0-rc.2` + 独立 `DSH_HOME` + dev profile + 无头 Chrome）实测：首启五步主按钮可见、
  hero 胶囊不挤压模式芯片、Era 工作台五板块、搜索「乱码」命中 9 条、文章详细解释预填 toast、
  术语详情、知识库提示词卡、1440px 与 1024px（右栏 343px）布局，0 控制台错误。

## 0.2.0 - 2026-12-23

> 本版本记录「引导与教程 + Client 插件 UI + 三项大工程（裁剪版）」以及发布前的系统性
> 代码审查与缺陷修复。版本号已升至 `0.2.0`；tag、Release 与 npm 发布仍由维护者手动执行。
> 注：本节描述 v0.2.0 初始交付时的「Era 指南」界面；后续 UI 重做将其改名为「Era 工作台」
> 并调整为五板块，见顶部 Unreleased。

### Added

- **引导与教程内容层**（`src/guide/`，零运行时依赖、无 Node 内置模块导入）：34 篇原创文章
  （入门通用 9 / 口上线 6 / 本体线 6 / 流程与进阶 5 / 常见问题 8）、30 条术语、4 组手册导读、
  8 条知识白话、17 条功能导览、6 条示例句、7 条出处；口上作者与本体开发者两条线并重。内容只做
  原创摘要并注明出处（见新增 `NOTICE-guide.md`），不转载纸蛇冰沙等「请勿转载」资料原文，也不
  收录模板 ERB 或游戏文本。
- **`era_guide` 工具**：只读 `list` / `read` / `search`，省略 `action` 时按 `id` / `query` 推断；
  未知 id 返回相近条目建议。同时提供 `era-guide` 运行时技能（只讲解、不改文件）与 `/era-help`
  静态速查卡命令；两者只在三个 Era 模式作用域可见。
- **Client 插件 UI（B 路线，`src/client/` → 单文件 `lib/client.js`）**：
  - 首启弹窗「Era 第一次见面」：本机第一次在会话中选中任意 Era 模式时弹一次，五步（认识 /
    三种模式 / 游戏目录 / 两条路线 / 示例句）；焦点陷阱、Esc、背景 `inert`、焦点归还；完成/关闭
    写 `localStorage['dsh-era-harness.guide.v1']` 后不再自动弹，可手动重开且不重置完成态。
  - 每次开始对话的轻提示：Era 会话输入区上方短暂显示「新手引导 · 重新打开新手引导」，约 8 秒
    自动消失、可手动关闭；点击强制重开弹窗。指南页顶部也可重新打开。
  - 空会话起手区（`看引导` + 3 个示例句）、输入区「📖 指南」小按钮、右栏「Era 指南」页
    （状态区 + 搜索 + 分类文章 + 术语表 / 手册导读 / 知识白话 / 功能导览 + 三个管理面板）、
    每篇「我还是听不懂，请详细解释」预填、`plugins.detail.section`「怎么用（五分钟上手）」、
    `plugins.bundle.activation` 启用引导条。
  - 草稿预填统一走 `setDraft`（无引用芯片）或 `captureInsertion + insertText`（有芯片）；
    有芯片时绝不回退 `setDraft`（插入失败由调用方改为复制提示词），任何路径都不调用 `submit`。
  - **纯净化**：会话组件按 `agentPreset ∈ {era, era-persona, era-unrestricted}` 门控，非 Era 或
    未知值直接返回 `null`；不注册设置页区块、引导账本、action-cards 或右栏全局入口。
- **入口拆壳**：`package.json` 拆分 `exports["."]` → `lib/host.js`（空壳零注册，供裸包名根行
  `era-harness-client` 挂 Client 半侧）、`exports["./tools"]` → `lib/index.js`、`exports["./client"]`
  → `lib/client.js`；根 `cordis.patch.yml` 增至 4 条根 insert（1 根行 + 3 preset）。
- **一键更新 eraTW**：`era_update_check`（只读，GitGud archive / 本地目录 / `.tar.gz`）、
  `era_update_apply`（冲突裁决 `resolutions`、`expectedPlanHash`、`dryRun`、先备份到
  `<gameRoot>/_备份/update_backup_*`、临时文件 + rename 原子写、state 最后写、`update.lock` 防并发）、
  `era_update_rollback`（默认最近备份，支持 `dryRun`）。非 `dryRun` 的 apply/rollback 即使
  `权限全开` 也**始终弹审批**；`.era-harness/`、`_备份/`、`sav/`、`debug/`、`.git/` 为受保护前缀。
  v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令（面板改为填入提示词）。
- **专属知识库**：`era_kb_list` / `era_kb_read` / `era_kb_scaffold`，存放在
  `<工作区>/.era-harness/knowledge/<slug>/`；`scaffold` 走写盘审批并仅允许写工作区/`gameRoot` 的
  `.era-harness/knowledge/` 子树；每轮只在 Era 会话注入启用库的索引摘要（≤4096 字节，安全截断）。
- **全局记忆**：`era_memory`（`list` / `add` / `update` / `remove`），存
  `<DSH_HOME>/era-harness/global-memory.json`，原子写、损坏备份 `.corrupt-<stamp>`；上限 50 条、
  每条 200 字；只在 Era 会话注入（≤4096 字节）。新增配置项 `globalMemory`（默认 `true`）。
- **Client 构建管线**：`tsconfig.client.json` + 纯 Node 包装脚本 `scripts/build-client.mjs`
  （不引入 bundler）；`npm run build` 依次构建 host、client 类型与 `lib/client.js`
  （35 modules / 179,982 bytes）。
- **文档**：`README.md` 顶部「五分钟上手」、工具表与四块新能力契约、已知限制；`NOTICE-guide.md`
  并加入 `files`；`locale/zh.json` 保持 title/description（0.3.0 插件元数据无 detail/quickstart 字段）。

### Changed

- `src/index.ts` 的 `inject` 增加 `skills`、`commands`、`systemPrompt`；工具总数 15 → **23**。
- `src/policy.ts`：`era_kb_scaffold` 纳入写盘审批门控；`era_update_apply` / `era_update_rollback`
  非 `dryRun` 始终 `ask`；更新工具与 KB scaffold 增加各自根/工作区 guard 例外。
- `src/config.ts` 新增 `globalMemory` 默认 `true`（旧字段默认值不变）。
- `src/guide/query.ts` 的搜索摘要不再剥离工具名里的下划线（`era_read_erb` 不再显示成
  `erareaderb`），并在 `test/guide-data.test.ts` 加断言。

### Fixed

- **Client 草稿预填在有引用芯片时不再回退 `setDraft`**（`src/client/prefill.ts`）：芯片存在时
  `setDraft` 会覆盖整个草稿并丢掉引用；现在 `insertText` 失败或缺少插入 API 时返回 `false`，
  由各入口走「复制提示词」兜底。
- **更新器加锁提前且覆盖无变化分支**（`src/domain/update/apply.ts`）：非 `dryRun` 在读取
  state / 列出更新源之前就拿 `update.lock`，把「没有文件需写入但更新基线」的分支也纳入锁内；
  `rollbackUpdate` 同样在选备份前加锁，避免并发 apply 改变「最近备份」。`dryRun` 仍不加锁、
  不创建 `.era-harness`。
- **符号链接逃逸防护**：更新器拒绝 `<gameRoot>/_备份` 或 `.era-harness` 为符号链接/非目录
  （备份分配、查找、显式 `backupDir`、state 写入与锁创建均检查）；专属知识库拒绝
  `<workspace>/.era-harness` 或 `knowledge` 为符号链接/非目录，store、guard 与同步/异步
  提示收集器一致跳过。
- **专属知识库工具不再绕过作用域守卫**（`src/policy.ts`）：`era_kb_list` / `era_kb_read` /
  `era_kb_scaffold` 的显式 `workspaceRoot` 只能是当前会话工作区或配置的 `gameRoot`；
  `era_kb_scaffold` 审批理由会显示显式 `workspaceRoot`。
- **启用提示条按包名严格门控**（`src/client/ActivationNote.ts`）：`packageName` 缺失或不是
  `dsh-era-harness` 时返回 `null`，不再误渲染到其他插件的启用流程。
- **Client 打包器模块表查找改为 `hasOwnProperty`**（`scripts/build-client.mjs`）：避免
  `toString` / `constructor` 等原型链键被误判为模块；顺带移除未使用的导入与占位语句。
- **全局记忆 ID 时间戳使用注入时钟**（`src/domain/memory/store.ts`）：`makeId` 改用
  `this.now()` 而非 `Date.now()`，与 `createdAt`/`updatedAt` 保持一致。
- 文档：删除 `知识库/10` §10.20 中不准确的「GitGud 分页」验收表述（实现为单次
  `archive.tar.gz` 下载，未做分页 tree API）。

### Tests

- `npm run typecheck`: 0 errors（主 tsconfig + client tsconfig 经 `tsconfig.test.json` 覆盖）。
- `npm test`: **428 tests / 423 passed / 5 skipped / 0 failed across 92 suites**（跳过项为 2 条
  `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例：KB 分片 1 条、备份/写盘 2 条）。
- `npm run build`: 成功，`lib/client.js` 35 modules / 179,982 bytes。
- `npm pack --dry-run`: 440 个文件，包含 `lib/host.js`、`lib/index.js`、`lib/client.js`、
  `cordis.patch.yml`、`locale/zh.json` 与四份 NOTICE；不含 `.client-build/`、测试或临时文件。
- 本轮复审新增回归用例：有芯片预填不回退 `setDraft`、apply 先锁后列更新源与无变化基线分支
  受锁保护、`_备份` / `.era-harness` 符号链接拒绝、KB 工作区守卫与 symlink 注入拒绝、
  `ActivationNote` 缺 `packageName` 不渲染。
- 隔离 Web 实测（dsh `0.3.0-rc.2` + 独立 `DSH_HOME` + dev profile + 无头 Chrome CDP）：
  标准模式零 Era DOM；首次选中 Era 模式弹出五步首启、焦点陷阱/Esc/背景 inert/账本写入后不再弹；
  每次新开 Era 会话出现短提示并约 8 秒消失；hero 按钮、输入区「📖 指南」、指南页状态区/搜索/
  全部分类视图/三个面板、详细解释预填不发送、插件详情「怎么用」、模式切换即时门控与纯净化均通过；
  `/` 菜单在 Era 会话出现 `era-help` 与 `era-guide`，标准模式没有。
- 自动化覆盖：`test/guide-data.test.ts`、`test/guide-tool.test.ts`、`test/client-helpers.test.ts`
  （含 gate、草稿预填不提交、存储容错与客户端源码静态扫描）、`test/client-bundle.test.ts`
  （假 loader、slot 白名单、零 Node 依赖）、`test/kb.test.ts`（11，1 skip）、`test/memory.test.ts`
  （12）、`test/update-*.test.ts`（8 个文件 40 例），以及扩展的 `test/plugin-wiring.test.ts`、
  `test/patch.test.ts`、`test/policy.test.ts`、`test/config.test.ts`。

## 0.1.2 - 2026-12-21

### Changed

- **Code license changed from Apache-2.0 to MIT-NC** (MIT License with a non-commercial
  restriction; see `LICENSE`). Releases `0.1.0` and `0.1.1` remain under Apache-2.0.
  Bundled third-party data keeps its own licenses (see the `NOTICE-*.md` files).

## 0.1.1 - 2026-12-14

### Changed

- **Host baseline moved to dsh `0.3.0-rc.2`** (tested 2026-12-14): `peerDependencies` are now
  `@deepseek-ai/cordis ~4.2.0`, `@deepseek-ai/dsh-tools 0.3.0-rc.2`,
  `@deepseek-ai/schemastery ~3.20.0`, and all `@deepseek-ai/dsh-*` dev dependencies follow
  `0.3.0-rc.2`. `engines.dsh` widened from `>=0.2.0 <0.3.0` to `>=0.2.0 <0.4.0` so the 0.3 stable
  release is not rejected.
- **Neutral prompt wording**: the fourth iron rule in all three presets no longer names a content
  category; it only asks for `[dialogue omitted]` when quoting game text. `README.md` drops the same
  wording from its licensing notice. No behaviour or tool changes.
- Verified on the upgraded baseline: `typecheck` clean, **315 tests / 311 pass / 4 skip**, build
  clean; the bundle still composes in a fresh `0.3.0-rc.2` profile and the Web UI boots. The `lib/`
  output is byte-identical to the `0.3.0-rc.1` build, and the same checks passed on `0.3.0-rc.1`.

### Added

- **Three identity presets**: `era` (本体侧, order 5), `era-persona` (口上侧, order 6),
  `era-unrestricted` (权限全开, order 7). All three mount the same tool plane and differ only in
  `identity`, `requireWriteApproval`, and the first paragraph of the persona prompt.
- **`era_identity`**: read-only report of the current write scope plus optional path classification.
  `rootSource` is `config` / `inferred` / `none`; classification only looks at path segments relative
  to `gameRoot`, so a workspace folder named `口上工程` cannot flip the whole tree.
- **Write approval gate** on `tools/pre-execute` for `era_edit_erb` and `era_undo_edit`: a real
  (non-`dryRun`) write that crosses identities, or any write under `requireWriteApproval`, returns
  an `ask` decision with side, line range, and file path. Outside-root paths stay a hard guard denial.
- **`era_list_backups`** and **`era_undo_edit`**: list up to five per-file byte backups (newest
  first) and restore one byte-for-byte. Restore backs up the current file first, so an undo can be
  undone.
- **ERB structure validation**: relative block/bracket balance check for `IF/ENDIF`, `FOR/NEXT`,
  `WHILE/WEND`, `SELECTCASE/ENDSELECT`, `DO/LOOP`, `REPEAT/REND`, `TRYCATCH/ENDTRYCATCH`, and
  `()[]{}`; warnings are emitted only when the imbalance gets worse, and never block the write.
- **Patch contract tests**: `test/patch.test.ts` checks the three preset ids, orders, identity and
  approval values, shared tool plane, and preservation of the old `era` id without a YAML dependency.
- **`era_symbols`**: project-wide ERB symbol index. Answers "where is this defined", "who calls it"
  and "which calls point at nothing" — questions a one-file read cannot. Indexes `.erb` and `.erh`
  through the same logical-line reader as the structure check, so `[SKIPSTART]` regions and `{}`
  continuation blocks are seen the way the engine sees them. Reads names as "everything up to `(`,
  `,` or whitespace" because 29,669 of the 120,032 functions in the reference corpus carry Japanese
  characters and an ASCII identifier class would collapse them. `#FUNCTION` / `#FUNCTIONS` are
  attached to the label they follow, `JUMP` is followed to a `@function` and `GOTO` to a `$label`
  scoped to its owning function, `CALLFORM`-family targets are counted instead of guessed, and raw
  print text plus `PRINTDATA`/`STRDATA` bodies are excluded from reference scanning. Per-file
  `mtime + size` cache: 5.3 s cold / 0.5 s warm on 4,396 files, and switching roots drops the
  previous project. Five actions: `stats`, `find`, `refs`, `list`, `unresolved`.
- **`CHANGELOG.md`** and M4 packaging/install notes in `README.md`.
- **Headless smoke path**: the development PowerShell helper mounts the built plugin through a
  temporary `--patch` overlay, runs a headless dsh profile from the workspace, and defaults to
  `read-only` + `--approval-policy never`. It does not modify the game project or persistent profile.
- **CliDebug realtime debug tools**: `era_game_start` resolves an in-root Emuera candidate, asks for
  approval before spawning, registers the engine as a dsh background job, and waits for `hello`;
  `era_game_control` sends read-only `screen/state/buttons/log`, interaction `input/click/key`,
  `debug`, or `quit` to the already authorized session. The plugin injects the dsh `jobs` service so
  the engine's stdout/stderr can be read through the generic job output ring.
- **Engine session domain layer**: JSONL stdin/stdout framing, hello handshake, request/result id
  pairing, bounded event/output snapshots, exit cleanup, and a process-wide session registry keyed by
  dsh job id and normalized engine path.
- **`era_selftest`**: one bounded self-test job that spawns Emuera in CliDebug mode, hides its windows,
  runs `compile` / `boot` / `smoke` / `fuzz`, quits cleanly, and returns a Chinese report with checks,
  diagnostics, actions, output tail, exit code, and window state. `smoke` / `fuzz` require
  `allowProgress: true`; `compile` detects the parser's completion line before quitting.
- **Window hiding domain layer** (`src/domain/engine/window.ts`): `EnumWindows` by PID instead of the
  unreliable `MainWindowHandle`, hides every visible top-level window (debug console + game window),
  verifies with `IsWindowVisible`, and reports `hidden` / `unsupported` / `failed` without blocking.
- **`era_game_start` `hideWindow`**: optional per-session window hiding; the session snapshot now
  includes `window` and `windowDetail`.
- **Self-test scenarios** (`src/domain/engine/selftest.ts`): `compile` waits for the parse-complete
  line and quits the console prompt; `boot` polls `state` until `isWaitInput` because `ready` only
  means the protocol is up; `smoke` clicks or sends one input; `fuzz` uses a seeded `mulberry32`
  sequence for reproducibility.
- **Isolation and baselines** (`src/domain/engine/isolate.ts`, `baseline.ts`): `smoke/fuzz` default
  to a temporary copy (`keepCopy` / `copySaves` optional), and `compile` records/compares a
  diagnostic baseline outside the project. Fingerprints ignore line numbers and normalize the
  isolated copy root in both paths and messages, so a second copy does not look like 1726 new errors.
- **Window hiding is a real check**: `compile` now uses two 45s long-poll attempts; the `窗口隐藏`
  check runs for every scenario and fails the report when `hideWindow=true` but the window remains
  visible. `hideWindow=false` no longer adds a spurious check.
- **Diagnostic cap guard**: Emuera stops `Analysis.log` at 9999 `警告Lv` lines. `BaselineFile` and
  `BaselineComparison` carry `truncated`; a truncated compare fails with an explicit "尾部未比较"
  message instead of reporting `0 new / 0 removed`.
- **Complete diagnostic source**: `debug/console.log` is the engine's uncapped console dump,
  overwritten each Emuera launch. `compile` prefers it whenever the file exists and parses more
  diagnostics than `Analysis.log`, records a `full=true` baseline without `truncated`, and reports
  `diagnosticsSource` / `diagnosticsPath`. Isolated copies remain the cleanest baseline venue because
  they exclude `debug` and delete the copy afterward.
- **Manual smoke runner**: `scripts/selftest-smoke.mjs` for a real engine; `smoke/fuzz` isolate by
  default, `compile --baseline record|compare|off` and `--fail-on-new` control diagnostics.
- **Copy exclusions**: `era_selftest` accepts up to 20 `exclude` paths relative to `gameRoot`
  (case-insensitive, rejects absolute paths and `..`); non-empty `exclude` implies `isolate=true`.
  `exclude` is scoped into the baseline key so a reduced-copy baseline cannot overwrite the full
  baseline. Default copy exclusions also skip disposable generated state such as `.era-harness`
  cache and `lazyloading.dat`.
- **`exclude` limits established**: `exclude` is for copy time / targeted noise, not for making the
  `Analysis.log` path comparable when core ERB warnings already exceed the engine cap. Use the
  complete `debug/console.log` source on an isolated copy for baseline comparison.

### Changed

- `era_edit_erb` output now includes `identity`, `scope`, `approval`, and `warnings`; a successful
  write reports `approval: satisfied-before-write` when the gate applied, because the dsh approval
  UI is not part of the tool result.
- Backup names now include a random suffix (`<ISO>-<4 hex>__<name>`) so two writes in the same
  millisecond cannot overwrite each other's backup; `listBackups` sorts by the timestamp prefix and
  reports the backup time parsed from the name, not the copied file's preserved mtime.
- `isInsideRoot` now rejects only a true `..` parent segment, so a legitimate child such as
  `..hidden/A.ERB` is no longer misclassified as an escape.
- README rewritten for 14 tools, three presets, full `era-tools` config, undo, structure warnings,
  CliDebug debugging, hidden-window self-test, and M4 distribution.
- Dev smoke scripts now take explicit engine/runtime/project parameters instead of carrying a local
  username, target project path, or npx cache hash.

### Fixed

- **Structure check false positives**: block words were counted on physical lines, so `{expr}`
  interpolation, `#PRINTL` picture art, `$LOOP` labels, `IF` inside unquoted print text and
  `[SKIPSTART]` regions all moved the counters. On the reference corpus 256 of 4,396 files (5.8%)
  looked unbalanced — every one of them legal code. The check now reads **logical lines** (`{}`
  continuation blocks folded, `[SKIPSTART]` / `[IF_DEBUG]` dropped, `;!;` / `;^;` payload kept as
  code), counts a block word only in **statement position**, no longer treats `{}` as a bracket
  pair, and skips brackets inside raw print text (`PRINTV`/`PRINTS` still count: those take an
  expression). Same corpus after the rewrite: **0** block imbalance, **0** `{}` errors, 9 bracket
  files (0.2%, indexed art tables). `{}` continuation mistakes — unclosed, stray, nested, or a
  marker sharing its line with text — are now reported themselves, and an unclosed `[SKIPSTART]`
  is reported too: it silently drops everything after it, which would otherwise look like a
  perfectly balanced file.
- **Non-isolated `compile` diagnostic source**: the old fallback only read `debug/console.log` when
  the file was absent before spawn, so a second non-isolated run fell back to the 9999-line capped
  `Analysis.log`. The reader now inspects the post-spawn console dump and uses it when it parses more
  diagnostics; regression tests cover a missing file, an existing overwritten dump, and a second
  launch after the pre-existing dump.
- **Truncated encoding read**: a byte cap that cut through a UTF-8 multi-byte character no longer
  forces the prefix through strict UTF-8 validation; the trimmed prefix stays on a character
  boundary, truncated reads report a `truncated` encoding confidence, and write-back remains blocked.
- **Atomic write durability**: temporary ERB/backup files are `fsync`ed before rename instead of
  relying on the OS cache alone.
- **Isolated-copy link safety**: symbolic links under the game tree are skipped when building the
  temporary copy, so an isolated session cannot copy a link out of the project root.
- **Engine output memory bound**: retained stdout/stderr chunks use a per-channel byte ring; old
  chunks are discarded and already-created reads mark the gap lossy instead of accumulating for the
  whole session.
- `era_undo_edit` now receives the resolved config instead of an unused `_config`, and reports the
  identity/scope/approval that applied to the restore.
- Approval reason includes the affected line range (`startLine`, `lineCount`) when present.
- **Bounded reads:** `readTextFile` now opens and reads at most the requested byte cap instead of
  loading a whole multi-MB log into memory; non-positive caps are rejected. `era_read_erb` window
  mode reads at most 32 MiB and refuses a truncated prefix instead of returning misaligned line
  numbers. `era_edit_erb` also refuses a write whose encoded result would exceed 32 MiB.
- **Config and gate hardening:** `maxBytes` / `maxLogBytes` require at least 1. `dryRun` only bypasses
  approval for `era_edit_erb`; a stray `dryRun` on `era_undo_edit` can no longer skip the gate.
- **Root boundary:** `era_profile(root=...)` is now inside the same hard guard as every other
  path-bearing tool. Boundary checks resolve symlinks/junctions through the nearest existing
  ancestor, so a junction inside the game tree cannot escape the root.
- **Output bounds:** `era_log_diagnose` caps fatal detail at 20 lines and 240 chars per field and
  `maxDiagnostics` at 100; engine/variant strings are clipped. `era_profile` caps directory/family
  lists at 50 and encoding samples at 500. Reference/knowledge lookups cap query length and reject
  non-finite limits.
- **Backup safety:** restore only accepts a regular backup file under that target's backup directory;
  a symlinked backup pointing outside is rejected. `writeErbText`/`restoreErbBackup` reject a target
  that is itself a symlink instead of replacing the link with a regular file.
- **Profile traversal:** profile child reads (config/DIM/CSV) and tree scans no longer follow symlinks
  out of the project root; a relative configured `gameRoot` is normalized for `era_profile` too.
- **CSV parsing:** quoted commas and doubled quotes in enumeration names are preserved.
- **Path edge cases:** `sliceTextLines` clamps a NaN start line; `era_identity` normalizes a relative
  configured root; `assertWindowFullyRead` and window/render semantics now have regression coverage.
- **Engine session cleanup and bounds:** handshake failures dispose the spawned child instead of
  leaving an orphan; job completion always settles when disposal detaches listeners; retained
  console output is kept under its byte cap; job output reads honor byte offsets and mark gaps
  lossy; matched command failures use a dedicated `ERA_ENGINE_COMMAND_FAILED` code instead of the
  launch-failure code. `screen`/`log` accept a bounded optional `lines` count, and `log` accepts
  an optional `hideInfo` flag.
- **`era_game_start` root fallback:** with no `gameRoot`, the engine launch now resolves the project
  root from the session workspace (`Session.header.cwd`) instead of failing immediately. The approval
  reason names the root and its source (config / session workspace); a missing engine lists both the
  workspace and the `gameRoot` configuration as ways out. New tests cover workspace fallback, config
  precedence, and both error paths.

### Tests

- `npm run typecheck`: 0 errors.
- `npm test`: **315 tests / 311 passed / 4 skipped across 59 suites**; two skipped cases require
  Windows file-symlink permission, two are corpus gates (need `ERATW_GAMEDIR`). With the variable
  set: 313 passed / 2 skipped in 6.2 s.
- `test/symbols-extract.test.ts` (23) pins the extraction rules: Japanese function names, `#FUNCTION`
  as a trailing attribute (and as a leading one), labels scoped to their owner, `CALL`/`JUMP`/`GOTO`
  kept apart, no double-count for `CALL FOO(1)`, calls inside `CALL` arguments still found, formed
  names counted rather than guessed, raw print text and `PRINTDATA` bodies ignored, `[[name]]`
  blanked, `;!;` payload kept as code.
- `test/symbols-index.test.ts` (13) covers the cache: a second build re-reads nothing, only the
  changed file is re-read, `refresh` bypasses the cache, and switching roots drops the previous
  project. Plus case folding, cross-file references, dead `CALL`/`GOTO` reporting, and
  expression-only built-ins not being reported as missing.
- `test/symbols-corpus.test.ts` is the second `ERATW_GAMEDIR` gate: no duplicate non-event function
  (the corpus has 7 duplicate names, all `EVENT*`, which the engine allows), dead references under
  0.5% (measured 30 / 244,933 = 0.012%), and formed calls plus `$labels` actually detected.
- `test/logical-lines.test.ts` (15) pins the engine's read step: CR/LF/CRLF splitting, `{}` block
  folding and its four error shapes, `[SKIPSTART]` / `[IF_DEBUG]` dropping, an unclosed
  `[SKIPSTART]` being reported instead of silently truncating the read, `[IF]`/`[ELSE]` branch
  selection with and without a macro table, `;!;` payload, U+3000 indentation, `[[name]]` not being
  a preprocessor line.
- `test/structure.test.ts` gains the engine-shaped cases: statement-position counting, `{}` never a
  bracket pair, raw-print brackets literal, `[SKIPSTART]` immunity, `;!;IF` counting, the
  unclosed-`{}` and unclosed-`[SKIPSTART]` warnings, and pointing at the problem the edit added
  rather than the first one of its kind.
- `test/corpus.test.ts` is the `ERATW_GAMEDIR`-gated corpus gate (400 evenly sampled real files,
  ~0.6 s): 0 block imbalance, 0 `{}` errors, bracket noise ≤2%. Unset variable means **not run**,
  not green.
- `npm run build`: success.
- Copy exclusion coverage: sibling directories (`archive` vs `archive2`) are not confused, case
  differences match, invalid absolute/`..` paths are rejected, and the copy actually omits
  `.era-harness` / `lazyloading.dat`; baseline scope changes when `exclude` changes.
- Real-engine process smoke covered `hello`, `ready`, `state`, `screen`, `buttons`, and `log`;
  sessions exited cleanly with no orphan Emuera process.
- Real self-test smoke on a temporary copy covered `compile`, `boot`, `smoke`, and `fuzz`; visible
  top-level windows were hidden, scenarios exited cleanly, and the isolated copy was deleted afterward.
- Isolated and non-isolated `compile compare` covered the 9999-diagnostic cap guard: a truncated
  baseline fails closed instead of reporting a misleading clean compare. The complete
  `debug/console.log` source is used when it parses more diagnostics than `Analysis.log`.
- Window hiding retries after handshake because the game window may not exist immediately after
  `hello/ready`; the report records `hidden`, `unsupported`, or `failed`.
- The dsh host UI registers the three Era presets and all reference/knowledge/identity/engine tools;
  fixture-based write, backup, undo, and approval flows were exercised and left the fixture unchanged.
