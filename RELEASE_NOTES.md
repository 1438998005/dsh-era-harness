# dsh-era-harness 0.5.0

面向 eraTW / Emuera 的 DeepSeek Harness 插件更新：借鉴外部引擎项目 `emuera-tty` 的调研结论，
一次性落地编辑语义 lint、符号索引加载期诊断与写盘审计日志，并完成一轮代码审查修复。工具总数仍为
**23 个**（无新工具，扩展既有工具契约 + 新域模块）。

> 发布方式：由 tag `v0.5.0` 触发的 GitHub Actions 构建发布，资产为 `dsh-era-harness-0.5.0.tgz`
>（打 tag 前本文件为 Release 正文草稿）。上一版为 `v0.4.0`。

## 本次变更

### 新增

- **编辑语义 lint（新 `src/domain/lint/erb-lint.ts`）**，并入 `era_edit_erb` 的 `warnings` 输出，
  与结构告警同「相对恶化才报」规则（编辑没新增问题就不报）：
  - **字符串 `>=`/`<=` 语义陷阱**：操作数呈字符串型（`"…"` 字面量 / `STR:` 族 / `RESULTS` /
    返回 STR 的内建调用）时提示 vanilla Emuera 把字符串 `>=`/`<=` 当严格 `<` 求值
    （仅 EEv56-anontw/EEv57 修复），给出 `<` / `>` / `==` / `!=` 替代写法。`PRINT*` 原文行与
    `PRINTDATA`/`STRDATA`/`DATALIST` raw 块整行跳过（`PRINTV`/`PRINTFORM` 内插表达式不查，
    属已知盲区）。
  - **`#` 行位置**：函数体内出现于语句/`$`标签之后的 `#` 行告警（引擎原话「#行只能在函数声明后
    立刻使用」，且该行会被引擎忽略）；首个 `@` 前的文件级声明与函数头连续 `#` 行合法。
- **`era_symbols` 新 `lint` 动作**（新 `src/domain/symbols/diagnostics.ts` + `system-calls.ts`）：
  - **重复非事件函数**：同名 ≥2 定义、非 `EVENT*`，附 ≤3 个 `file:line` sites；哪个定义生效取决于
    引擎加载顺序与文件系统排序，机器间可能不同。
  - **内建表达式函数名覆盖**：与内建函数表（331 名）撞名的定义，detail 写明引擎门控
    （`システム関数の上書きを許可する` 未开时加载直接报错）。语句名定义合法，有意不查。
  - **零引用候选**：零静态引用且排除 `EVENT*`、引擎直调名（`SHOW_STATUS` / `USERCOM` / `COM<n>` /
    `COM_ABLE<n>` / `ABLUP<n>` 等根集）与 `#FUNCTION(S)` 表达式函数；定义文件含 `CALLFORM` 族语句的
    **整文件静默**（CALLFORM 短路）。候选 ≠ 死代码，删前先搜动态派发。
  - `stats` 以一行 note 附三张表的全量计数。
- **写盘审计日志（`write-erb.ts`）**：每次成功写入/恢复追加一行到备份根的 `write-log.tsv`
  （时间、`write|restore`、目标、备份路径、字节、sha256）；≥2000 行自动砍半；日志失败绝不影响
  已验证写入。`era_list_backups` 返回增 `writeLog` 并渲染。

### 改进

- `era_edit_erb` warnings 并入语义 lint 结果（渲染标题改为 warnings）；schema 不变。
- `era_symbols` 输出 schema 增 `duplicates` / `builtinOverrides` / `neverCalled`；描述更新。
- `era_list_backups` 输出 schema 增 `writeLog: string[]`；描述更新。
- 版本号 `0.4.0` → `0.5.0`；`engines.dsh` 保持 `>=0.2.0 <0.5.0` 不变。

### 修复（代码审查，2027-01-03）

- 内建覆盖检查初版连语句名表一起查（`@ADDCHARA` 等语句名函数会被误报）→ 对照 emuera-tty 对引擎
  `CheckUserLabelName` 的复刻收窄到内建**表达式函数**名。
- `era_symbols stats` 的 lint 计数初版复用 `limit=50` 截断数组，大语料下失真 → 无上限扫描、
  note 报全量计数。

### 验证

- `npm run typecheck`：0 错误。
- `npm test`：**538 tests / 533 pass / 5 skipped / 0 fail / 112 suites**
  （跳过项为 2 条 `ERATW_GAMEDIR` 语料闸 + 3 条 Windows 符号链接权限用例）；相对 0.4.0 的 502 例新增 36 例。
- `npm run build`：成功，`lib/client.js` 40 modules / 255,432 bytes。
- **未做/未验证**：dsh 桌面端实机走查新渲染文案；真实工程 `era_symbols lint` 全量统计待回填。

## 安装

> 本 Release 资产为 `dsh-era-harness-0.5.0.tgz`（tag `v0.5.0`）。上一版为 `v0.4.0`。

1. 下载 Release 的 `dsh-era-harness-0.5.0.tgz`。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中该 `.tgz`。
3. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/download/v0.5.0/dsh-era-harness-0.5.0.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

安装后**开新会话**，在模式下拉里选 `Era 编辑模式 · 本体侧`、`Era 编辑模式 · 口上侧`
或 `Era 编辑模式 · 权限全开`。已有会话不会切换模式。

> 不要用 Release 页自动生成的 “Source code” 压缩包；它没有 `lib/`，安装后会加载失败。
> tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

## 前提与限制

- dsh `>=0.2.0 <0.5.0`；已在 `0.3.0-rc.2` 与 `0.4.0-rc.2` 上验证（2026-12-14 / 2027-01-01）。
- Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口和 `era_game_start` 需要本机
  `Emuera.exe`。只读、编辑、符号、日志与 Client UI 不依赖特定游戏引擎。
- 需要自备 eraTW / Emuera 工程；插件不附带游戏本体或引擎，也不携带游戏脚本正文或素材。
- 语义 lint 与符号 lint 均为**告警不阻断**：候选 ≠ 死代码，删除前先检索动态派发；
  `PRINTV`/`PRINTFORM` 内插表达式不查字符串比较，属已知盲区。
- `era_symbols lint` 未在真实工程回填全量统计；`era_game_control` 的 v0.4.0 新契约尚未在真实
  Emuera 进程上重跑验证；`era_selftest` 的隐藏窗口仍是过渡方案（需要交互式桌面）。
- 图像附件模块 `imageAttach` 只是范式模块，当前没有任何截图生产者；模型视觉能力未接入。
- 一键更新 v1 不支持 `.zip`、分页目录树 API、窗口化合并与 `/era-update` 命令；
  GitGud 源只走 `archive.tar.gz` 端点。
- npm 包 `dsh-era-harness` **尚未发布**；当前公开渠道是 GitHub Release tarball。
- 接口和 preset 配置仍可能调整。问题请提到
  <https://github.com/1438998005/dsh-era-harness/issues>。

## 校验

Release 资产由 GitHub Actions 在 tag 上重新构建并打包；资产摘要可通过 GitHub Releases API 的
`assets[].digest` 核对。
