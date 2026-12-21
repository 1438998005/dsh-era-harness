# Changelog

All notable changes to `dsh-era-harness` are recorded here.

The project is at `0.1.2`; this round is a patch release over `0.1.1`. The public
GitHub Release (`v0.1.2`) is distributed as the prebuilt `dsh-era-harness-0.1.2.tgz`;
the npm package is not published yet. The repository was initialized on 2026-12-13.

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
