# Changelog

All notable changes to `dsh-era-harness` are recorded here.

The project is at `0.5.0` (2027-01-03, source; not yet published). The latest published release is
`v0.4.0` (2027-01-02), built by the tag-triggered GitHub Actions workflow as
`dsh-era-harness-0.4.0.tgz`; the release before that is `v0.3.0` (`dsh-era-harness-0.3.0.tgz`).
The npm package is not published yet. The repository was initialized on 2026-12-13.

## 0.5.0 - 2027-01-03

> 本版本按外部引擎项目 `emuera-tty` 的调研结论（`知识库/22`），一次性落地编辑语义 lint、符号索引
> 加载期诊断与写盘审计日志，并完成一轮代码审查修复（内建覆盖口径收窄、stats 计数截断）。工具总数
> 仍为 **23 个**（无新工具，扩展既有工具契约 + 新域模块）；版本号 `0.4.0` → `0.5.0`；
> `engines.dsh` 保持 `>=0.2.0 <0.5.0` 不变；尚未打 tag / 发布 GitHub Release；npm 未发布。

### Added

- **编辑语义 lint（新 `src/domain/lint/erb-lint.ts`）**，并入 `era_edit_erb` 的 `warnings` 输出，
  与结构告警同「相对恶化才报」规则（编辑没新增问题就不报）：
  - **字符串 `>=`/`<=` 语义陷阱**：操作数呈字符串型（`"…"` 字面量 / `STR:`、`STRNAME:`、
    `SAVEDATA_TEXT:` / `RESULTS` / 返回 STR 的内建调用，内建表复用 emuera-lsp 数据）时提示
    vanilla Emuera 把字符串 `>=`/`<=` 当严格 `<` 求值（仅 EEv56-anontw/EEv57 修复），给出
    `<`/`>`/`==`/`!=` 替代写法。`PRINT*` 原文行与 `PRINTDATA`/`STRDATA`/`DATALIST` raw 块整行跳过
    （`PRINTV`/`PRINTFORM` 内插表达式不查，属已知盲区）。
  - **`#` 行位置**：函数体内出现于语句/`$`标签之后的 `#` 行告警（引擎原话「#行只能在函数声明后
    立刻使用」，且该行会被引擎忽略）；首个 `@` 前的文件级声明与函数头连续 `#` 行合法。
- **`era_symbols` 新 `lint` 动作**（新 `src/domain/symbols/diagnostics.ts` + `system-calls.ts`）：
  - **重复非事件函数**：同名 ≥2 定义、非 `EVENT*`，附 ≤3 个 `file:line` sites；哪个定义生效取决于
    引擎加载顺序与文件系统排序，机器间可能不同。
  - **内建表达式函数名覆盖**：与 emuera-lsp 内建函数表（331 名）撞名的定义，detail 写明引擎门控
    （`システム関数の上書きを許可する` 未开时加载直接报错）。**语句名定义合法，有意不查**
    （引擎 `CheckUserLabelName` 只守卫表达式函数名）。
  - **零引用候选**：零静态引用且排除 `EVENT*`、引擎直调名（`SHOW_STATUS`/`USERCOM`/`COM<n>`/
    `COM_ABLE<n>`/`ABLUP<n>` 等根集）与 `#FUNCTION(S)` 表达式函数；定义文件含 `CALLFORM` 族语句的
    **整文件静默**（CALLFORM 短路，`SymbolIndex` 新增 `formedCallFiles`）。候选 ≠ 死代码。
  - `stats` 以一行 note 附三张表的**全量计数**（无上限扫描）；`lint` 动作输出受 `limit` 约束并给截断 note。
- **写盘审计日志（`write-erb.ts`）**：每次成功写入/恢复追加一行到备份根的 `write-log.tsv`
  （时间、`write|restore`、目标、备份路径、字节、sha256）；≥2000 行自动砍半保留 1000；
  日志失败绝不影响已验证写入。`era_list_backups` 返回增 `writeLog`（该文件最近 ≤limit 条审计行）并渲染。

### Changed

- `era_edit_erb` warnings 并入语义 lint 结果，渲染标题改为「warnings (write still applied; structure
  pairing, {} continuation and semantic lint)」；schema 不变（`warnings: string[]`）。
- `era_symbols` 输出 schema 增 `duplicates` / `builtinOverrides` / `neverCalled`（lint 动作填充）；
  工具描述更新。
- `era_list_backups` 输出 schema 增 `writeLog: string[]`；描述更新。
- 版本号 `0.4.0` → `0.5.0`。

### Fixed（代码审查，2027-01-03）

- 内建覆盖检查初版连语句名表一起查（`@ADDCHARA` 等会被误报）→ 对照 emuera-tty `parser.rs` 对引擎
  `CheckUserLabelName` 的复刻收窄到**内建表达式函数名**；`BuiltinOverrideRow` 去掉 `kind` 字段。
- `era_symbols stats` 的 lint 计数初版复用 `limit=50` 的截断数组，大语料下失真 → stats 无上限扫描、
  以 note 报全量计数，截断行只归 `lint` 动作。

### Tests（2027-01-03）

- `npm run typecheck`：0 错误。
- `npm test`：**538 tests / 533 pass / 5 skipped / 0 fail / 112 suites**（跳过项为 2 条 `ERATW_GAMEDIR`
  语料闸 + 3 条 Windows 符号链接权限用例）；相对 0.4.0 的 502 例新增 36 例。
- 新增：`test/lint.test.ts`（20 例）、`test/symbol-lint.test.ts`（11 例）、`test/write-log.test.ts`（5 例）。
- `npm run build`：成功，`lib/client.js` 40 modules / 255,432 bytes。
- **未做/未验证**：dsh 桌面端实机走查新渲染；真实工程 `era_symbols lint` 全量统计（真值待回填）；
  GitHub Release 由 tag `v0.5.0` 触发，**尚未打 tag**。

## 0.4.0 - 2027-01-02

> 本版本按外部插件 `agent-play-plugin` 的调研结论（`知识库/21`），一次性补强引擎工具契约、会话治理与
> 自测可靠性，并做了一轮代码审查修复。工具总数仍为 **23 个**（无新工具，扩展既有工具契约与输出）；
> 版本号 `0.3.0` → `0.4.0`；`engines.dsh` 保持 `>=0.2.0 <0.5.0` 不变；GitHub Release 由 tag
> `v0.4.0` 触发（资产 `dsh-era-harness-0.4.0.tgz`）；npm 未发布。

### Added

- **`era_game_control` 契约补强**：
  - **动作后回读**：`input` / `click` / `key` / `debug` 执行后自动读一次实时状态，返回
    `stateAfter { waitingFor, state, isWaitInput, inputType?, alive, moved, readAt }`；文本渲染追加
    `<state-after moved="…" alive="…">`；未移动时提示先 `screen`/`state` 确认，不要盲目重发。
  - **超时降级**：交互动作超时不再抛错，改为 `timedOut: true`、`settled: false` 并回读实时状态；
    只读命令（`state`/`screen`/`buttons`/`log`）失败时仍抛错，但附带 `[失败现场]`（会话存活/PID、
    引擎输出尾部、stderr 尾部）并保留 `ERA_ENGINE_COMMAND_TIMEOUT` 等错误码。
  - **增量输出**：每次调用返回自上次控制调用以来的新增输出 `outputDelta`（≤16 KB 尾部）；超限时
    完整文本落盘到 `%TEMP%\dsh-era-harness\<jobId>\` 并给出 `outputDeltaPath`；大结果 `resultSummary`
    超 64 KB 同样落盘 `resultPath`。
  - **批量动作**：新增 `actions`（≤10 项，顺序执行），返回 `results[]`；遇 `quit` 停止；某步会话退出
    时跳过余下动作。
  - **未读不重发**：上次控制调用之后新到的 `dialog` / `wait` 事件未读时，新的交互动作不发送，先返回
    `pending { type, seq, text?, ageMs? }` 与 `settled=false`；批量动作整批保持不发送。
  - **多会话与结果附带**：未给 `jobId` 且本 agent 有多个会话时，错误列出可用 id；结果带 `sessions[]`。
  - **`quit` 返回日志尾**：`logTail`（≤4 KB）与工作目录说明。
  - **新鲜度标注**：快照 `observedAt`、`stateAfter.readAt`、控制结果 `observedAt`。
- **会话注册表治理**：会话记录所属 agent（`exec.agent.id`），控制调用默认只能解析本 agent 的会话；
  每个 agent 最多同时持有 3 个会话；agent 销毁（`agent/disposed`）与插件卸载（`ctx.effect`）时自动
  优雅关闭其会话；启动失败路径「失败即弃」（移除注册表 + 终止进程 + kill job）。
- **协议层补强（`CliDebugSession`）**：事件带 `seq` / `at`；新增 `eventSeq()`、`eventsAfter()`、
  `waitForEventAfter()`；`send()` 在 stdin 关闭/进程退出/已关闭时抛 `ERA_ENGINE_SESSION_ENDED`；
  未换行输出超过 1,048,576 字符时截断并保留末尾 1000 字符；新增有界 `recentStderr()`。
- **`era_selftest` 动作生效校验**：`smoke` / `fuzz` 每个动作前后同时比对等待态与画面，只有两者都
  未变化才重试同一动作（最多 2 次），每次重试写 `note`，总次数进 `report.retries`；不新增失败检查项。
- **图像附件范式模块**：新增 `src/domain/engine/imageAttach.ts`（`pngDimensions` / `attachPngImage`），
  按「附件存储 → 模型输入模态 → 限额 → 保存」逐层探测并降级为说明，不抛错；**尚未接任何截图生产者**。
- **包元数据**：新增 `icon.svg`（自绘鸟居标），`package.json` 增加 `./icon` 导出并纳入 `files`；
  `README.md` 新增「引擎工具操作要点与已知陷阱」节与引擎工具 runbook。

### Changed

- 会话按 agent 归属后，其他 agent 的 `jobId` 不可控制（报 `forbidden` 并列出本 agent 可用 id）；
  无主会话（旧调用/测试）仍对所有 agent 可见；同一引擎路径仍全局只能一个会话。
- `era_game_control` 输出 schema 扩展（`stateAfter` / `settled` / `timedOut` / `pending` / `logTail` /
  `notes` / `outputDelta*` / `sessions` / `results` / `observedAt`）；`era_selftest` 报告 schema 新增 `retries`。
- 版本号 `0.3.0` → `0.4.0`。

### Fixed（代码审查，2027-01-02）

- `CliDebugSession.dispose()` 先置 `disposed` 再调 `kill()` 导致从不终止存活子进程（握手失败会泄漏引擎进程）→ 先 kill 再置位，并在移除监听后补挂空 `error` 监听。
- `readOutput()` 在未换行缓冲内续读时重复吐出头部，且共享 `TextDecoder` 的 `stream:true` 会串字节 → 按字节切片、去掉流式解码。
- `recentOutput()` / `recentStderr()` 对单条超长最新行不裁剪 → 取末尾字节并加 `…` 前缀，守住 ≤16 KB 快照契约。
- 批量 `actions` 的 item notes 在顶层重复渲染 → 只保留在 `results[i].notes`。
- 未读守卫固定 50 条窗口会漏掉最早的未读 `wait`/`dialog` → 扫描全部保留事件。
- 落盘文件名同毫秒互相覆盖、`safeFilePart('..')` 可越出目录 → 加计数器、拒绝纯点名。
- 动作前实时 `state` 读失败时静默用缓存基线误报「动作未生效」→ 明确标注并抑制强结论；`status` 读失败补说明。
- `imageAttach`：`requestHeader()` 异常穿透、`pngDimensions` 不校验 `IHDR` → 降级为说明并校验首块类型。

### Tests（2027-01-02，Node 24.21.0）

- `npm run typecheck`：0 错误。
- `npm test`：**502 tests / 497 pass / 5 skipped / 0 fail / 106 suites**（跳过项为 2 条 `ERATW_GAMEDIR`
  语料闸 + 3 条 Windows 符号链接权限用例）；相对 0.3.0 的 471 例新增 31 例。
- 新增/扩展：`test/engine.test.ts`、`test/game-tool.test.ts`、`test/selftest.test.ts`、
  `test/image-attach.test.ts`（9 例）、`test/plugin-wiring.test.ts`。
- `npm run build`：成功，`lib/client.js` 40 modules / 255,432 bytes。
- `npm pack --dry-run`：455 个文件，包含预构建 `lib/`、`cordis.patch.yml`、`locale/zh.json`、`icon.svg` 与六份 NOTICE。
- **未做/未验证**：真实 Emuera 进程上重跑新控制契约；`imageAttach` 未接截图工具；dsh 桌面端实机走查新渲染文案。

## 0.3.0 - 2026-12-28

> 本版本在 `v0.2.0` 之后完成一次面向 Era 系列游戏插件/工具生态的外部审计，落地三项可复用的高价值
> 能力（`CALLSHARP` 插件方法解析、内建名表兜底、块嵌套配对告警），并加固 ERB 写盘链路
> （stale-source 守卫、写后回读校验、CP932 字节级 splice）。工具总数仍为 **23 个**（无新工具，
> 扩展既有工具契约）；版本号 `0.3.0`；GitHub Release 由 tag `v0.3.0` 触发；npm 未发布。

### Added

- **`CALLSHARP` 插件方法解析（`era_symbols`）**：
  - 引用类别新增 `sharp`（`CALLSHARP` 不再记作普通 `call`）；新增
    `src/domain/symbols/plugins.ts`，每次构建**只读**扫描 `<gameRoot>/plugins`（或 `Plugins`）
    顶层带 `PluginManifest` 标记的 DLL（单文件 ≤64 MB、最多 64 个，用 latin1 读字节，**不加载、
    不执行**），从元数据字符串提取候选方法名（`FooMethod` → `FOO` 干名 ×「token 前缀 + 干名」
    组合，上限 200,000；注册名按大小写不敏感匹配）；
  - `era_symbols stats` 新增 `pluginDlls` / `pluginMethodCount` / `pluginDir` 字段，文本输出在有
    插件时追加 `plugins: N DLL(s) in plugins/ · M CALLSHARP method name(s) indexed`；
    `unresolved` / 命中插件候选名的 `CALLSHARP` 不再算死引用；`find` 区分「插件 DLL 提供」/
    「引擎内建」/「未定义」三类原因；
  - 目标工程（`Emuera_skiaV19.0.1_x64.exe`，4,752 个 `.erb/.erh`，`plugins/` 4 个带
    `PluginManifest` 的 DLL）实测：`CALLSHARP` 死引用 **37 → 0**，总死引用 **69 → 32**（其余 32
    条为该版本真实死引用）。
- **内建名表兜底（`src/domain/reference/builtins.ts`）**：
  - 只搬数据、不搬代码，来源 `Poboking/emuera-lsp`（MIT，commit `dfae8ee`）的
    `builtins.tsv` / `opcodes.tsv`：`BUILTIN_FUNCTIONS` 331 个（返回类型 / 参数个数上下限）、
    `BUILTIN_STATEMENTS` 315 个（语句别名 → 规范名）、`findBuiltin` / `describeBuiltin`；
  - `era_reference` 输出新增 `builtin` 字段：快照未命中但命中内建表时给出「内建表确认：…」
    （返回类型与参数个数，或规范语句名），并在文本提示快照不是上游全量；`era_search_reference`
    零命中且查询为内建名时追加同款确认；目录视图加「内建表兜底」行；`era_symbols find` 对无 ERB
    定义的内建名给出 note。快照命中时仍以 CC BY-NC 4.0 快照为准。
- **块嵌套配对告警（`era_edit_erb` 结构告警，`src/domain/structure.ts`）**：
  - `analyzeStructure` 新增 `mismatches: BlockMismatch[]`（`kind: 'mismatch' | 'stray' |
    'unclosed'`，字段 `line` / `open` / `found` / `expected` / `label` / `message`），
    `StructureWarning.kind` 新增 `'pair'`；栈式扫描能发现「计数平衡但交叉嵌套」「错闭词」
    「杂散闭词」，并覆盖 `TRYCATCH` / `ENDTRYCATCH`（规则移植自 `udonko777/erabasic-analyze`，
    MIT OR Apache-2.0，按 MIT 署名，commit `476f12a`）；
  - 按「kind + 开词 + 闭词 + 标签」签名计数，只在编辑后**新增**配对问题时告警；同一标签已有
    `block` 告警时不重复报；真实目标工程全量 4,752 文件配对问题为 0。
- **写盘链路加固（`era_edit_erb` / `era_undo` 及其域模块）**：
  - **stale-source 守卫**：`readTextFile` 返回已读字节的 `sha256`；`writeErbText` 接受
    `expectedSha256`，写入前若文件已被他处改动则拒绝（`ERA_WRITE_STALE_SOURCE`）；
  - **写后回读校验**：写入/撤销后从磁盘回读并比对字节；不一致时自动回滚（恢复备份或删除新建
    文件）并报 `ERA_WRITE_VERIFY_FAILED`；`WriteOutcome` / `RestoreOutcome` 新增 `sha256` /
    `verified`，工具输出与文本渲染（`verified: sha256 … (read back from disk)`）同步；
  - **CP932 字节级 splice**：对 `decode → encode` 往返不稳定的 CP932 文件，按行切分原始字节，
    只重编码实际改动的中间段，未改动行（含 NEC/IBM 重复映射字符）保持原始字节；无法安全映射时
    fail-closed（`ERA_WRITE_ENCODING_DRIFT`）。
- **第三方声明与文档**：新增 `NOTICE-erabasic-analyze.md`、`NOTICE-emuera-em.md`，在
  `NOTICE-emuera-lsp.md` 追加内建名表数据节；`package.json` `files` 纳为 6 份 NOTICE；`README.md`
  同步 `era_symbols` / `era_edit_erb` / `era_reference` / `era_search_reference` 说明、版权声明、
  已知限制与分发文件列表。

### Changed

- **`era_symbols` 的 `CALLSHARP` 引用统计口径**：`CALLSHARP` 从 `call` 类移入新增的 `sharp`
  类；`SymbolIndex` 新增 `pluginDir` / `pluginDlls` / `pluginMethods`（`pluginMethods?` 可选，
  兼容手工构造的旧索引）。
- **`era_edit_erb` 结果**：输出新增 `sha256`、`verified` 字段；结构告警的 `kind` 取值扩展为
  `block | bracket | logical | pair`。
- **`era_reference` 输出**：新增 `builtin` 字符串字段（快照命中时为空串）。
- **插件 DLL 的扫描时机**：`scanPlugins` 在每次 `buildSymbolIndex` 时无条件重新执行（不进逐文件
  缓存），替换或新增插件 DLL 后无需 `refresh` 即在下次 `era_symbols` 调用生效；`README.md` 已知
  限制中此前的相反表述已更正。
- 版本号 `0.2.0` → `0.3.0`；`engines.dsh` 保持 `>=0.2.0 <0.4.0` 不变；代码许可由自写的 MIT-NC 升级为 **MITNC-1.1**（MIT + No Capture，SPDX `LicenseRef-MITNC-1.1`；此前以 MIT-NC 发布的副本仍按原许可，v0.1.0 / v0.1.1 仍为 Apache-2.0）。

### Tests（2026-12-28，前端改造前）

- `npm run typecheck`：0 错误。
- `npm test`：**451 tests / 446 pass / 5 skipped / 0 fail / 95 suites**（跳过项为 2 条
  `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）。
- 新增/扩展用例（+18）：`test/structure.test.ts` 追加 `describe('block pairing')` 8 例；
  `test/symbols-extract.test.ts` 加 `CALLSHARP → sharp` 1 例；`test/symbols-index.test.ts` 加
  `describe('CALLSHARP plugin methods')` 5 例（合成 DLL 字节）；新建
  `test/reference-builtins.test.ts` 4 例；`test/write.test.ts`（+56 行）与 `test/undo.test.ts`
  增写 stale-source、回读校验、CP932 字节保留与撤销校验断言。
- 语料闸（`ERATW_GAMEDIR` 指向 `Emuera_skiaV19.0.1_x64.exe` 真实目标工程，4,752 个
  `.erb/.erh`）：`test/corpus.test.ts`、`test/symbols-corpus.test.ts` 2/2 通过；全量配对问题 0。
- `npm run build`：成功，`lib/client.js` 35 modules / 227,820 bytes。
- `npm pack --dry-run`：450 个文件，包含预构建 `lib/`、`cordis.patch.yml`、`locale/zh.json` 与
  六份 NOTICE（`reference` / `knowledge` / `emuera-lsp` / `erabasic-analyze` / `emuera-em` /
  `guide`）。

### 前端主题与皮肤（2027-01-01 追加，随 0.3.0 发布）

> 仅改 `src/client/` 前端外观与对应测试，不动工具、审批、写盘与插槽门控；版本号仍为 `0.3.0`。

- **token 分层（`src/client/styles.ts` 重写）**：`color` 对象全部改指 `--era-*`（保留宿主 `--dsw-alias-*` fallback），
  新增 `accentInk` / `tagBg` / `tagFg` / `catBasics` / `catKojo` / `catSelf` / `catWorkflow` / `catFaq` / `dimmed`；
  `.era-ui` 把 38 个 `--era-*` 语义变量映射到宿主 token（亮色派生 `--era-faint` / `--era-dimmed` / `--era-accent-ink` /
  `--era-ok` / `--era-warn` / `--era-error` 用 `color-mix` 加深，暗色块只覆盖 12 个对比度敏感变量）；
  新增 `--era-shadow-*` 阴影变量、`--era-brand-*` 品牌变量、`--era-mask`；`ERA_CSS` 改为具名导出供测试解析。
- **角色皮肤系统（新增 `src/client/skin.ts`）**：`host`（默认，跟随宿主）/ `reimu-night`（博丽 · 朱夜）/
  `reimu-day`（博丽 · 本殿白）/ `marisa-night`（魔理沙 · 星夜）；每套皮肤块显式写全 38 个 `--era-*` 并声明
  `color-scheme`；`applyEraSkin` 同时写/移除 `<html>` 与 `<body>` 的 `data-era-skin`；存储键
  `dsh-era-harness.skin.v1` 只存显式选择（选回 `host` 删除键，非法值回落 `host`，无 `document` 安全）；
  新增 `acquireEraSkin()` 引用计数与 `src/client/ui/useEraSkin.ts`（`useEraSkinSurface` / `useEraSkinControl`）。
- **品牌与图标**：新增 `src/client/ui/EraBrandMark.ts`（随皮肤切换的自绘 SVG 纹章：三横线 / 鸟居 / 星形，`host` 为中性标识）、
  `src/client/ui/icons.ts`（21 个图标 path 从 `GuidePage.ts` 抽出，新增 `WorkspaceGlyph`）、
  `src/client/ui/SkinSwitcher.ts`（顶栏皮肤按钮 + 下拉菜单，`data-era-action="skin-menu"` / `skin-<id>`，外部点击与 Esc 关闭）。
  首启弹窗头部换用纹章、底部新增「外观」一行（四个 chip，`data-era-action="onboarding-skin-<id>"`）；工作台顶栏与总览文案改为「能力板块」、
  统计改读 `SECTIONS.length`（5）。
- **非 Era 模式隔离**：`index.ts` 激活时不写皮肤属性，属性只在 Era 会话表面挂载期间存在、卸载即清除；
  全局槽 `DetailSection` / `ActivationNote` 根节点带 `data-era-skin="host"` 并被皮肤选择器 `:not([data-era-skin="host"])` 豁免。
  切回标准模式后 `<html>`/`<body>` 无 `data-era-skin`、无 `.era-ui` 节点，存储保留，再进 Era 自动恢复。
- **组件整理**：`GuidePage` / `OnboardingDialog` / `GuideButton` / `HeroOptions` / `GuideHint` / `DetailSection` 去掉本地图标与裸
  `--dsw-` 类别色；accent 文字统一用 `--era-accent-ink`，强调色 `--era-accent` 只用于发光/软底/焦点；弹窗阴影走
  `--era-shadow-dialog`；`storage.ts` 的 `defaultStorage()` 改为导出。
- **测试**：新增 `test/theme.test.ts`（16 例）与 `test/fixtures/dsh-theme-tokens.json`（宿主 `0.3.0-rc.5` 亮/暗各 129 个已解析
  token）；`test/client-helpers.test.ts` 断言 `color.brand/brandText/accent` 走 `--era-*`；`test/client-bundle.test.ts` 新增
  bundle 含 `data-era-skin` / `--era-primary-bg` / `--era-accent-ink` / `reimu-night` 且不含 `label-on-color` / `brand-primary` 的断言。
- **2027-01-01 代码审查修复（`知识库/09` #16–#20）**：
  - 遮罩：首启弹窗遮罩挂 `className: 'era-ui'`，四套皮肤下 `--era-mask` 实测解析为各自遮罩色；
  - 对比度：三套皮肤 `--era-faint` 调为 `#AD949E` / `#6F5963` / `#A29D91`，`--era-dimmed` 改为 `var(--era-faint)`；
    对比度测试配对 34 → 41 组（补 `surface-2` / `surface-3` / `accent-soft` 与 `dimmed` 配对）；
    另修激活 chip 计数 `opacity: 0.75` 导致的 `reimu-day` 4.02（改为继承色，并加源码守卫）；
  - 变量分层：`radius.*` / `font.*` 改为先走 `--era-radius-*` / `--era-font` / `--era-mono`，`.era-ui` 补
    `--era-radius-xs` / `--era-radius-panel`；
  - 皮肤运行时：`readEraSkin` 内存选择优先于存储（写存储失败时本次会话仍生效），新增对应测试；
  - 切换器：`SkinSwitcher` 重写键盘与焦点管理（打开聚焦当前项、↑/↓ 循环、Home/End、Esc 与选中后焦点归还触发按钮、
    点击外部关闭、触发按钮 `aria-controls` 指向菜单 `id`）；
  - 测试：`test/theme.test.ts` 16 → 20 例（新增 radius/font、内存优先、遮罩 `.era-ui`、激活 chip 计数守卫共 4 例）。
- **验证（2027-01-01 修复后）**：`npm run typecheck` 0 错误；`npm test` **471 tests / 466 pass / 5 skipped / 0 fail / 100 suites**；
  `npm run build` 成功（`lib/client.js` 40 modules / 255,432 bytes）；隔离 dsh `0.3.0-rc.2` Web + 无头 Chrome 走查
  10 组主题界面实测对比度全部 ≥ 4.5（0 失败）、0 控制台错误，并验证 Era → 标准模式 → Era 的皮肤隔离与恢复；
  修复后复验：四套皮肤遮罩实测色正确、工作台五板块（含上手指南列表/文章）逐页审计最低 4.72 / 0 失败、
  切换器键盘焦点与隔离回归通过、0 控制台错误。

### 参考数据增量同步（2027-01-01 追加，随 0.3.0 发布）

> 只动 `src/domain/reference/data/` 的数据与相关文案 / 计数 / 声明，不改工具行为与版本号；
> 上游锚点 `41451be6`（2026-10-27 初版快照）→ `ab05a985`（2026-12-29，2027-01-01 抓取核对）。

- **新增 6 条**：`AUDIO_BUS` / `AUDIO_BUS_QUERY` / `AUDIO_CTL` / `AUDIO_DUCK` / `AUDIO_PLAY` /
  `AUDIO_QUERY`（上游 EWP audio v1 接口页，`engines: ['skia']`，按字母序插于 ASSERT 与 AWAIT 之间）。
- **更新 5 条目**：`VARSET`（下标个数与角色维 warning）、`THROW`（`@BEFORE_THROW` 联动 warning＋
  脚本侧运用要点 note）、`Emuera/system_flow`（错误处理运用要点引用块）、`Emuera/HTML_PRINT#DIV`
  与 `tutorial/html-syntax`（`<div>` 嵌套 4 层 / `row` 横排 / `gap` / 自动高度与块占位 /
  相邻边框共享 / `&nbsp;` 等，对应上游 `fdef6fe5` / `15c31c5d` / `8d87958b` / `a056cc4b`）。
- **规模**：404 → **410 条**、725 → **740 个原始名字**（可解析 701 → 716）；`REFERENCE_SOURCE_SHA` /
  `REFERENCE_FETCHED_AT` 同步；11 个 part 头注释与 `NOTICE-reference.md` 增量小节同步。
- **老快照转换缺陷修复（与兄弟项目 era-harness-core 的生成数据交叉验证发现）**：
  - `MATH_EXTENSION`：老生成器只解析第一张签名表，缺三角/端数处理 9 个 Skia 函数的签名行与
    可检索名（`SIN` / `COS` / `TAN` / `ASIN` / `ACOS` / `ATAN` / `FLOOR` / `CEIL` / `ROUND`），
    body 还残留两张简化表格——已补齐 13 行签名 / 14 个名字并清理 body（该页在 41451be6→ab05a985
    之间无上游变更，属历史转换缺陷）；
  - `tutorial/event-functions`：正文的「标题相关系统函数表」被误解析成签名（`params` 里是说明文）
    且从 body 误删——已清空签名并补回表格（保留 dsh 侧既有的引擎源码片段脱敏占位）。
- **文案与文档**：`era_reference` 工具描述、上手指南文章、鸣谢注记、`manual-groups` 头注释中的
  快照数字同步为 410/740；包内 `README.md` 数字行与新增「鸣谢」节；`RELEASE_NOTES.md` /
  `NOTICE-guide.md` 数字行。
- **测试**：`test/reference.test.ts` 计数断言 410 / 740 /「410 条」；`test/reference-builtins.test.ts`
  兜底例子中 `ROUND` 已进快照（`EXPOMENT`/`EXPONENT` 并存），换用 `EXPONENT` / `ADDSPCHARA`；
  总测试数仍 471。
- **兄弟交叉验证**：与 `era-harness-core`（同锚点 ab05a985 的独立生成实现，`packages/era-harness-core/src/reference/data/`）全量比对：条目集 410=410 完全一致、名字索引 740=740 完全一致、首签名逐条一致；summary 仅 DIV 条目摘要措辞差异（非错误）；body 差异为两条转换管线风格（图标 `[Skia]` 前缀、脱敏占位 vs 源码行号引用）所致，内容均忠实上游。

### 宿主兼容性跟进 dsh 0.4.0-rc.2（2027-01-01 追加，随 0.3.0 发布）

- **版本声明抬升**（用户拍板）：`engines.dsh` `>=0.2.0 <0.4.0` → **`>=0.2.0 <0.5.0`**；peerDeps `@deepseek-ai/cordis` `~4.2.0`→`~4.3.0`、`@deepseek-ai/dsh-tools` `0.3.0-rc.2`→`0.4.0-rc.2`、`@deepseek-ai/schemastery` `~3.20.0`→`~3.21.0`；devDeps 九个 `@deepseek-ai/dsh-*` 包同步 `0.4.0-rc.2`。与宿主 0.4.0-rc.2 的实际共享库版本对齐，npm install 0 peer 冲突。
- **兼容性核查（先于改动完成）**：类型层——9 个 0.4.0-rc.2 系包类型对插件 src+test 跑 strict 全量 `tsc --noEmit` **0 错误**；行为层——隔离 `DSH_HOME` + `dsh 0.4.0-rc.2 web --patch` 实测 host half（23 工具）激活正常、client half 零告警、HTTP 鉴权路由正常。插件 import 面不受 0.4.0 破坏性变更（PTC/agents.create/Forge/MessageSourceMap/TS7.1）影响。
- **`skipLibCheck` 改 `true`**（`tsconfig.json`，client 编译本就是 true）：上游 `@deepseek-ai/dsh-llm` 0.4.0-rc.2 的 `.d.ts` 自带 TS2308（`MessageSourceMap` 在 `types.ts` 与 `message.ts` 双源导出，`export *` 撞名，0.4.1-alpha.2 仍未修），上游缺陷不应阻塞本包编译；本包 `src` 类型检查不受影响。上游修复后可改回并重跑三件套。
- **验证**：`npm run typecheck` 0 错误；`npm test` **471 tests / 466 pass / 5 skipped / 0 fail / 100 suites**；`npm run build` 40 modules / 255,432 bytes。
- 事实登记 `知识库/06` §6.0（0.4.0-rc.2 快照 + 兼容性核查小节）、`知识库/20` §20.7。

## 0.2.0 - 2026-12-23

> 本版本记录「引导与教程 + Client 插件 UI + 三项大工程（裁剪版）」、发布前的系统性代码审查与
> 缺陷修复，以及随后的 Client UI 重做与「Era 工作台」五板块信息架构调整。版本号 `0.2.0`；
> GitHub Release 由 tag `v0.2.0` 触发的 `.github/workflows/release.yml` 发布；npm 未发布。

### Added

- **引导与教程内容层**（`src/guide/`，零运行时依赖、无 Node 内置模块导入）：34 篇原创文章
  （入门通用 9 / 口上线 6 / 本体线 6 / 流程与进阶 5 / 常见问题 8）、30 条术语、4 组手册导读、
  8 条知识白话、17 条功能导览、6 条示例句、7 条出处；口上作者与本体开发者两条线并重。内容只做
  原创摘要并注明出处（见新增 `NOTICE-guide.md`），不转载纸蛇冰沙等「请勿转载」资料原文，也不
  收录模板 ERB 或游戏文本。
- **`era_guide` 工具**：只读 `list` / `read` / `search`，省略 `action` 时按 `id` / `query` 推断；
  未知 id 返回相近条目建议。同时提供 `era-guide` 运行时技能（只讲解、不改文件）与 `/era-help`
  静态速查卡命令；两者只在三个 Era 模式作用域可见。
- **Client 插件 UI「Era 工作台」（B 路线，`src/client/` → 单文件 `lib/client.js`）**：
  - 视觉系统：`ensureEraStyles()` 向 `<head>` 注入唯一 `#era-harness-ui-styles`（无 `document`
    环境安全 no-op），样式挂在 `.era-ui` 作用域；主按钮使用 host 对比安全 token
    (`--dsw-alias-button-primary-fill` / `--dsw-alias-label-primary-foreground`)，交互强调用
    `--dsw-alias-state-business-primary`；`.era-workspace` 用容器查询，窄侧栏（≤560px）自动切
    顶部横向导航。
  - 首启弹窗「Era 第一次见面」：本机第一次在会话中选中任意 Era 模式时弹一次，五步（认识 /
    三种模式 / 游戏目录 / 两条路线 / 示例句）；品牌头、进度条、可选卡片与主按钮重绘；焦点陷阱、
    Esc、背景 `inert`、焦点归还；完成/关闭写 `localStorage['dsh-era-harness.guide.v1']` 后不再
    自动弹，可手动重开且不重置完成态。
  - 每次开始对话的轻提示：Era 会话输入区上方短暂显示「新手引导 · 重新打开新手引导」，约 8 秒
    自动消失、可手动关闭；点击强制重开弹窗。Era 工作台顶部也可重新打开。
  - 空会话起手区（`Era 工作台` + `读工程 / 写口上 / 看日志` 3 个示例句）、输入区「Era 工作台」
    按钮、右栏「Era 工作台」页（五个对等板块：总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新；
    上手指南含搜索、分类文章、术语表 / 手册导读 / 知识白话 / 功能导览；知识库 / 记忆 / 更新各有
    步骤卡、边界说明、提示词卡与复制按钮）、每篇「我还是听不懂，请详细解释」预填、
    `plugins.detail.section`「怎么用（五分钟上手）」、`plugins.bundle.activation` 启用引导条。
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
  v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令（Era 工作台「游戏更新」板块改为填入提示词）。
- **专属知识库**：`era_kb_list` / `era_kb_read` / `era_kb_scaffold`，存放在
  `<工作区>/.era-harness/knowledge/<slug>/`；`scaffold` 走写盘审批并仅允许写工作区/`gameRoot` 的
  `.era-harness/knowledge/` 子树；每轮只在 Era 会话注入启用库的索引摘要（≤4096 字节，安全截断）。
- **全局记忆**：`era_memory`（`list` / `add` / `update` / `remove`），存
  `<DSH_HOME>/era-harness/global-memory.json`，原子写、损坏备份 `.corrupt-<stamp>`；上限 50 条、
  每条 200 字；只在 Era 会话注入（≤4096 字节）。新增配置项 `globalMemory`（默认 `true`）。
- **Client 构建管线**：`tsconfig.client.json` + 纯 Node 包装脚本 `scripts/build-client.mjs`
  （不引入 bundler）；`npm run build` 依次构建 host、client 类型与 `lib/client.js`
  （35 modules；最终构建 227,820 bytes，见 Tests）。
- **文档**：`README.md` 顶部「五分钟上手」、工具表与四块新能力契约、已知限制；`NOTICE-guide.md`
  并加入 `files`；`locale/zh.json` 保持 title/description（0.3.0 插件元数据无 detail/quickstart 字段）。

### Changed

- `src/index.ts` 的 `inject` 增加 `skills`、`commands`、`systemPrompt`；工具总数 15 → **23**。
- `src/policy.ts`：`era_kb_scaffold` 纳入写盘审批门控；`era_update_apply` / `era_update_rollback`
  非 `dryRun` 始终 `ask`；更新工具与 KB scaffold 增加各自根/工作区 guard 例外。
- `src/config.ts` 新增 `globalMemory` 默认 `true`（旧字段默认值不变）。
- `src/guide/query.ts` 的搜索摘要不再剥离工具名里的下划线（`era_read_erb` 不再显示成
  `erareaderb`），并在 `test/guide-data.test.ts` 加断言。
- **Client UI 重做与信息架构调整**：原「Era 指南」改名为 **「Era 工作台」**，右侧改为五个对等板块
  （总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新）；新增共享 CSS（`ensureEraStyles`）与容器查询，
  窄侧栏自动切为横向导航；专属知识库 / 全局记忆 / 游戏更新补齐步骤卡、适用边界、提示词模板与复制按钮；
  新手引导弹窗、hero 起手区、输入区按钮、插件详情与启用引导条同步视觉更新；指南内功能导览与技能文案同步新名称。
- 指南文章与功能导览文案同步为「Era 工作台」五板块，并修正不实描述：知识库/全局记忆没有可直接列表、
  开关的表单；`era_memory` 只支持 `list` / `add` / `update` / `remove`，没有 `clear`。

### Fixed

- **所有主按钮白底白字**：`styles.ts` 原先用 `--dsw-alias-brand-primary` 配
  `--dsw-alias-label-on-color`，在 dsh 暗色主题下两者都是白色。现主按钮改用
  `--dsw-alias-button-primary-fill` / `--dsw-alias-label-primary-foreground` /
  `--dsw-alias-button-primary-hover`，交互强调改用 `--dsw-alias-state-business-primary`。
- **总览页 hero 被压缩**：`.era-hero` 在右栏纵向 flex 容器中被 `overflow:hidden` 压到只剩 eyebrow；
  修复为 `.era-workspace-content` 子项 `flex-shrink: 0`。
- **窄侧栏导航挤压**：容器宽 ≤560px 时右侧 186px 固定导航挤扁内容；改为顶部横向滚动并收紧内容边距
  （1024px 视口下右栏 343px 无横向溢出）。
- 开发期补丁生成器 `make-dev-patch.mjs` 现替换全部 `dsh-era-harness/tools` 行（原先只替换第一处）。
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

- `npm run typecheck`：0 错误（主 tsconfig + client tsconfig 经 `tsconfig.test.json` 覆盖）。
- `npm test`：**430 tests / 425 pass / 5 skipped / 0 fail / 93 suites**（跳过项为 2 条
  `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例：KB 分片 1 条、备份/写盘 2 条）。
- `npm run build`：成功，`lib/client.js` 35 modules / 227,820 bytes。
- `npm pack --dry-run`：440 个文件，包含 `lib/host.js`、`lib/index.js`、`lib/client.js`、
  `cordis.patch.yml`、`locale/zh.json` 与四份 NOTICE；不含 `.client-build/`、测试或临时文件。
- 回归用例：有芯片预填不回退 `setDraft`、apply 先锁后列更新源与无变化基线分支受锁保护、
  `_备份` / `.era-harness` 符号链接拒绝、KB 工作区守卫与 symlink 注入拒绝、`ActivationNote`
  缺 `packageName` 不渲染；主按钮 token 配对、无 `document` 时 `ensureEraStyles()` 安全、
  CSS 含窄侧栏 container query 与 `.era-workspace-content` 子项 `flex-shrink: 0`、tab 标题为 `Era 工作台`。
- 隔离 Web 实测（dsh `0.3.0-rc.2` + 独立 `DSH_HOME` + dev profile + 无头 Chrome CDP）：
  标准模式零 Era DOM；首启五步主按钮可见（亮色主题黑底白字）；hero 胶囊不挤压模式芯片；
  Era 工作台五板块与搜索「乱码」9 条、文章详细解释预填 toast、术语详情、知识库提示词卡均正常；
  1440px 与 1024px（右栏 343px 自动横向导航）布局无溢出；0 控制台错误。暗色主题按同一对
  fill/foreground token 由单测锁定配对，未重新截图。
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
