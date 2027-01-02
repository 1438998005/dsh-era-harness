# dsh-era-harness

给 **DeepSeek Harness（dsh）** 用的 eraTW / Emuera 工程 AI 编辑插件：提供三个 Era 编辑模式（agent preset）、23 个 `era_*` 领域工具，以及右侧栏「Era 工作台」界面。写盘有身份边界、逐次审批、自动备份与撤销；读取、检索、引擎自测与一键更新全程离线可用。

| 项目 | 现状（2027-01-03 核对） |
|---|---|
| 源码版本 | `0.5.0`（2027-01-03，源码已升版，**尚未打 tag / 发布**） |
| 公开 Release | GitHub 最新已发布 **`v0.4.0`**（资产 `dsh-era-harness-0.4.0.tgz`，910,651 bytes，sha256 `bf040fd93fea12f6c0e36af6fb492124ba152d4def495371815936c70ad0e0c8`，2027-01-02 发布） |
| 宿主 | DeepSeek Harness 桌面版 / `npx @deepseek-ai/dsh`；`engines.dsh` 为 `>=0.2.0 <0.5.0`（开发依赖与端到端走查锚定 `0.4.0-rc.2`，2027-01-01；本机桌面版同日已到 `0.4.0-rc.2`，兼容性核查通过：类型层 strict 全量 0 错误 + 隔离宿主实测加载零告警） |
| 目标工程 | Emuera / ERABASIC 工程，兼容 eraTW 4.981 画蛇添足版等 eraTW 系项目 |
| 代码许可 | **MITNC-1.1**（MIT + No Capture，SPDX `LicenseRef-MITNC-1.1`，source-available 非 OSI 开源）；数据与第三方组件分层声明，见[许可与第三方声明](#许可与第三方声明) |
| 验证状态 | `npm run typecheck` 0 错误；`npm test` 538 例 / 533 通过 / 5 跳过 / 0 失败 / 112 suites（跳过项为 2 条需 `ERATW_GAMEDIR` 的语料闸 + 3 条 Windows 符号链接权限用例） |
| npm | 包名 `dsh-era-harness` 已占用但**尚未发布**（npm 发布受 2FA 限制），请使用 GitHub Release tarball |

## 目录

- [这个插件是什么](#这个插件是什么)
- [安装](#安装)
- [五分钟上手](#五分钟上手)
- [三个身份模式](#三个身份模式)
- [配置](#配置)
- [工具一览](#工具一览)
- [工具详解](#工具详解)
- [Era 工作台](#era-工作台)
- [开发](#开发)
- [发布与分发](#发布与分发)
- [许可与第三方声明](#许可与第三方声明)
- [已知限制](#已知限制)
- [相关项目](#相关项目)

## 这个插件是什么

一个 dsh bundle 贡献四件事：

| 部分 | 落点 | 说明 |
|---|---|---|
| 三个模式（人设 / 工具清单 / 压缩策略） | `cordis.patch.yml` → `preset-era`、`preset-era-persona`、`preset-era-unrestricted` | 模式下拉里显示为「Era 编辑模式 · 本体侧 / 口上侧 / 权限全开」 |
| 23 个 era 工具 | `src/index.ts`（函数形态插件，`inject: ['tools', 'jobs', 'skills', 'commands', 'systemPrompt']`） | 工具行 `era-tools` 挂在三个 preset 的 `plugins` 列表里 |
| 客户端界面「Era 工作台」 | 根行 `era-harness-client`（裸包名 `dsh-era-harness`）→ `src/host.ts` 空壳（零注册）+ 预构建 `lib/client.js` | 只在 Era 会话渲染；非 Era 模式零界面 |
| 写盘身份与边界 | `src/policy.ts`（`tools/pre-execute` 审批 + `ctx.tools.guard` 单调拒绝） | 审批不通过就拒绝，批准后仍先备份再写 |

**工具与客户端界面都只在这三个 Era 模式里出现**：工具行挂在 preset 的 `plugins` 列表里，Client 组件逐个读取会话的 `agentPreset` 做门控；根行 `src/host.ts` 不注册任何工具、提示段或策略。非 Era 会话里，`/` 菜单也看不到 `era-help` 与 `era-guide`。

它能做什么：

- **编码安全地读写 ERB**：UTF-8 / UTF-8-BOM / CP932 自动判定并原样写回；写前备份、写后回读校验、可字节级撤销；结构告警（块不平衡、括号噪声、`{}` 续行块错误、配对错误）。
- **读懂工程**：工程画像、项目级符号索引（函数 / 标签 / 宏 / `CALLSHARP` 插件方法 / 死引用）、Emuera 日志诊断（不把日志正文送进模型）。
- **离线查手册与知识**：410 条 Emuera 指令快照 + 内建名表兜底 + 8 条精选纪律/机制知识，全程离线。
- **真实引擎调试与自测**：审批后拉起真实 Emuera CliDebug 后台会话；`era_selftest` 自动跑 compile / boot / smoke / fuzz，默认隔离副本。
- **新手引导**：34 篇文章、术语表、手册导读、知识白话、功能导览；`era_guide` 工具、`era-guide` 技能、`/era-help` 速查卡与客户端首启弹窗。
- **三项大工程**：eraTW 一键更新（检查 / 应用 / 回滚）、工作区专属知识库、跨项目全局记忆。

## 安装

### 从 GitHub Release 安装（当前公开渠道）

1. 打开 <https://github.com/1438998005/dsh-era-harness/releases/latest>，下载与版本对应的 `dsh-era-harness-<版本>.tgz`。
   - 当前公开最新 Release 为 `v0.4.0`，资产是 `dsh-era-harness-0.4.0.tgz`（910,651 bytes，sha256 `bf040fd93fea12f6c0e36af6fb492124ba152d4def495371815936c70ad0e0c8`，由 tag `v0.4.0` 触发的 GitHub Actions 构建发布）。
   - 上一版为 `v0.3.0`，资产 `dsh-era-harness-0.3.0.tgz`（878,582 bytes，sha256 `efd1f3ed43d9150bab6056124b3446d64ae5a4465c5c938876ffacec6abc7301`）。
2. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中下载的 `.tgz`。
3. CLI（先把 dsh 自带的 Node 24 与 pnpm 垫片放进 PATH，见[开发 · 环境前提](#环境前提)）：

   ```sh
   # 本地文件
   npx @deepseek-ai/dsh plugin --profile web add "<下载的 tgz 绝对路径>"
   # 或直接给 Release 资产 URL（把 <版本> 换成实际版本，如 0.4.0）
   npx @deepseek-ai/dsh plugin --profile web add "https://github.com/1438998005/dsh-era-harness/releases/download/v<版本>/dsh-era-harness-<版本>.tgz"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

> 不要下载 Release 页自动生成的 “Source code” 压缩包——它没有 `lib/`，安装后会加载失败。必须用 `dsh-era-harness-<版本>.tgz` 资产；tarball 已带预构建 `lib/`，不需要 `npm install`、`prepare` 或 `allowBuilds`。

### 从本地目录安装（开发）

从 GitHub clone 的目录**没有 `lib/`**（构建产物不入库）。先在本目录执行 `npm install && npm run build`，再按下面任一方式安装；只 link 源码会因缺少入口而加载失败。

1. 桌面版：Plugins（插件）→ Add plugin（添加插件）→ 选中本目录。
2. CLI：

   ```sh
   npx @deepseek-ai/dsh plugin --profile web add "<本目录绝对路径>"
   npx @deepseek-ai/dsh --profile web --dump-config
   ```

装的是本地目录时，dsh 会把它 link 进 profile；改了代码要重新构建（`npm run build`）并重启 dsh。`package.json` 的 `dsh.bundle` 会自动加载 `cordis.patch.yml`，不需要再传 `--patch`（重复传会叠一层）。

### 从 npm 安装（暂未发布）

`dsh-era-harness` 目前没有发布到 npm。请先用上面的 GitHub Release tarball；等 npm 可用后再改回 registry 安装。

### 安装之后

**开新会话**，在输入区上方的模式下拉里选三个 Era 模式之一。已有会话不会切换模式。本插件不放设置页；启用后插件卡片上会出现一条「下一步」引导条。

## 五分钟上手

第一次用按五步走，不必先读完全文。

1. **确认启用**：桌面版 Plugins（插件）页里启用 `dsh-era-harness`。
2. **选模式**：新建会话，在模式下拉里选一个 Era 模式——
   - 改工程本体 → `Era 编辑模式 · 本体侧`
   - 写口上 / 台词 → `Era 编辑模式 · 口上侧`
   - 已熟悉、想一次放开 → `Era 编辑模式 · 权限全开`（新手不建议）

   第一次选中任意 Era 模式的新会话，会自动弹出一次「Era 第一次见面」五步引导；之后每次开始对话，输入区会短暂出现「重新打开新手引导」的入口。
3. **确认工程目录**：在插件配置里把 `gameRoot` 填成 eraTW 工程根目录（含 `ERB/` 的目录）；留空时会回落到当前会话工作区。不确定是否生效，可以直接问 AI：「我的游戏目录当前生效是哪个？」
4. **开口说目标**：把「目标 + 文件/目录 + 约束 + 期望结果」说清楚。比如：
   > 带我认识一下这个 eraTW 工程：先只读，不改文件，告诉我目录结构和该从哪看起。

   > 读一下 `ERB/初期設定.ERB`，告诉我这个文件定义了哪些主要函数，每个函数一句话。

   > 帮我改 `口上/xxx.ERB` 第 120 行附近的台词，只改这一句，改完告诉我备份在哪。

   > 诊断最近一份 Emuera 日志，告诉我有哪些警告、集中在哪些文件。
5. **遇到不懂的**：
   - 输入区「Era 工作台」按钮 → 右栏打开 **Era 工作台**：五个板块（总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新）；上手指南内含分类文章（含 FAQ）、术语表、手册导读、知识白话、功能导览。
   - 输入 `/era-help` 看速查卡（不唤醒模型）；或让 AI 用 `era_guide` 读指定文章后白话讲解。
   - 模型侧还有 `era-guide` 技能：用户说「我不懂怎么开始」时自动按脚本讲解，且只讲解不改文件。

## 三个身份模式

身份不是人格，也不是说话风格，而是**可写文件范围**。这是旧 era harness 最显著的身份分区，在 dsh 里用三个原生 agent preset 表达（不再伪造每条消息的身份前缀）：

| 模式 | preset id | order | 可写范围 | 真写审批 |
|---|---|---|---|---|
| **Era 编辑模式 · 本体侧** | `era` | 5 | 工程根内、口上目录以外的系统脚本 / ERB / CSV / 配置 | 每次真写都问 |
| **Era 编辑模式 · 口上侧** | `era-persona` | 6 | 口上目录内的口上、`EVENT_MESSAGE`、`KOJO` 相关文件 | 每次真写都问 |
| **Era 编辑模式 · 权限全开** | `era-unrestricted` | 7 | 工程根内任意文件 | 不逐条问 |

共同规则：

- **跨身份不硬拒，转人工确认**。本体侧写口上文件、口上侧写系统文件，都会弹出带原因的审批；批准后仍先备份、再原子写入。
- **工程根之外硬拒**。除只读的 `era_identity`（它要能回答「根外」）外，所有 `era_*` 工具都受 `gameRoot` guard，根外路径返回 `ERA_OUT_OF_SCOPE`，与身份档位无关；权限全开也不放宽根外硬边界。
- **身份工具只读**。`era_identity` 只能报告当前身份和分类路径，不能把会话切到权限全开——身份由会话 preset 决定，模型无法自行提权。
- **未配置 `gameRoot` 时自动推断**。传一个位于 `.../ERB/...` 下的路径，就能从最后一个 `ERB` 段反推工程根。
- 旧 preset id `era` 保持不变，已有会话仍落在本体侧。新建会话默认「标准模式」，需要在模式下拉里重新选 Era 模式。

## 配置

工具行在 preset 里。要配置 `gameRoot`、口上目录或审批档位，在**用户 profile 的 `cordis.patch.yml`** 里按 id 覆盖对应 preset。`config` 是整块替换，必须重述该 preset 的完整字段和 `plugins` 列表（不能只写一个 `era-tools` 子行）：

```yaml
- id: preset-era
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: era
    name: Era 编辑模式 · 本体侧
    description: 面向 eraTW / Emuera 工程：编码安全的 ERB 读取与写盘、日志诊断、身份限定的本体侧编辑。
    order: 5
    plugins:
      # …把 cordis.patch.yml 里该 preset 的 plugins 整段抄过来，只改 era-tools 的 config：
      - id: era-tools
        name: dsh-era-harness/tools
        config:
          gameRoot: 'D:/path/to/your/eraTW-project'
          identity: self
          personaRoots: []
          requireWriteApproval: true
          maxBytes: 262144
          maxLogBytes: 4194304
          globalMemory: true
      # …其余 persona / agent-instructions / time-context / tool-* / skill-* / compaction 行原样保留
```

`era-tools` 的完整配置：

| 字段 | 默认 | 说明 |
|---|---|---|
| `gameRoot` | `''` | 目标工程根；空串表示未配置：文件工具靠传入的 ERB 路径自动推断且不启用根外硬边界，`era_game_start` 则退到当前会话工作区找引擎 |
| `identity` | `self` | `self` / `persona` / `unrestricted`，对应三个 preset |
| `personaRoots` | `[]` | 显式口上目录，绝对路径或相对 `gameRoot`；空数组表示按 `口上` / `KOJO` / `koujou` 段与 `KOJO*` 文件名自动识别 |
| `requireWriteApproval` | `true` | 每次真写是否转人工确认；权限全开 preset 设为 `false` |
| `maxBytes` | `262144` | 单次 `era_read_erb` 的字节上限 |
| `maxLogBytes` | `4194304` | 单次 `era_log_diagnose` 的字节上限（日志通常比源文件大一个量级） |
| `baselineDir` | `''` | `compile` 基线目录；空串用 `%USERPROFILE%\.dsh-era-harness\baselines`，不写目标工程 |
| `globalMemory` | `true` | 全局记忆开关；`false` 时不注入长期记忆段，`era_memory` 也拒绝修改 |

`era_game_start` 的工程根按「`gameRoot` → 当前会话工作区」解析：把游戏目录直接开成 dsh 工作区即可零配置启动，审批理由会写明工程根及其来源（配置 / 会话工作区）。两处都拿不到时返回 `ERA_ENGINE_NOT_FOUND`，并列出「把工作区设为游戏目录」与「在 preset 配置 `gameRoot`」两条出路。

## 工具一览

共 **23 个** `era_*` 工具，全部挂在三个 Era 模式的 `era-tools` 行下：

| 分组 | 工具 | 一句话 |
|---|---|---|
| 读取与诊断 | `era_read_erb` | 编码安全地读 `.erb`，支持行窗口 |
| 读取与诊断 | `era_log_diagnose` | 把 Emuera 日志变成有界诊断报告，正文不返回 |
| 读取与诊断 | `era_profile` | 只读扫描工程树，给出工程画像 |
| 读取与诊断 | `era_symbols` | 项目级符号索引：函数/标签/宏/插件方法定义、调用点、死引用、加载期 lint（重名/内建覆盖/零引用候选） |
| 读取与诊断 | `era_identity` | 报告当前身份，并分类一个路径属于哪一侧 |
| 写入与撤销 | `era_edit_erb` | 按行号区间改 `.erb`，保持编码/BOM/行尾，写前备份、写后校验、语义 lint 告警 |
| 写入与撤销 | `era_list_backups` | 列出某个 `.erb` 的备份与最近写入审计行，新的在前 |
| 写入与撤销 | `era_undo_edit` | 从备份字节级恢复，撤销本身也可撤销 |
| 离线参考 | `era_reference` | 离线查 Emuera 指令签名与语义，内建名表兜底 |
| 离线参考 | `era_search_reference` | 离线检索 410 条指令快照 |
| 离线参考 | `era_knowledge` | 读 8 条精选纪律/机制知识 |
| 离线参考 | `era_search_knowledge` | 检索这 8 条知识 |
| 引擎与自测 | `era_game_start` | 人工审批后拉起真实 Emuera CliDebug 后台调试会话 |
| 引擎与自测 | `era_game_control` | 向已授权会话发只读查询、交互/调试命令，或干净退出 |
| 引擎与自测 | `era_selftest` | 隐藏窗口拉起引擎，自动跑 compile / boot / smoke / fuzz |
| 引导与教程 | `era_guide` | 只读内置「引导与教程」：list / read / search 文章、术语、导览与示例 |
| 一键更新 | `era_update_check` | 只读检查 eraTW 上游更新，产出新增 / 更新 / 删除 / 冲突计划 |
| 一键更新 | `era_update_apply` | 应用更新计划：冲突裁决、可写性预检、先备份、原子写、写状态 |
| 一键更新 | `era_update_rollback` | 按备份（默认最近一次）还原文件与状态 |
| 专属知识库 | `era_kb_list` | 列出工作区专属知识库（损坏的库跳过并报原因） |
| 专属知识库 | `era_kb_read` | 读某个库的 `index.md` 或分片（按行窗口） |
| 专属知识库 | `era_kb_scaffold` | 新建空知识库骨架（`kb.json` + `index.md`）；走写盘审批 |
| 全局记忆 | `era_memory` | 跨项目全局记忆 list / add / update / remove（≤50 条、每条 ≤200 字） |

## 工具详解

### 读取与诊断

#### `era_read_erb`

读一个 `.erb`，**按 BOM → 严格 UTF-8 校验 → CP932 回退**判定编码，返回文本 + 编码事实。

| 参数 | 类型 | 说明 |
|---|---|---|
| `path` | string（必填） | `.erb` 绝对路径 |
| `maxBytes` | number | 整读的字节上限，默认取配置 |
| `startLine` | number | 行窗口起点（1 起）；给了就走分页 |
| `lineCount` | number | 窗口行数，缺省到文件尾 |

大文件请用 `startLine`/`lineCount` 分页：窗口模式先读取完整文件（上限 32 MiB），再按行切，保留原始 CRLF，头行显示 `lines 12-31 of 1100`；文件超过 32 MiB 时直接以 `ERA_READ_FAILED` 拒绝，**不会用截断前缀切出看似正常但行号错位的窗口**。

返回的 canonical 值：`{ path, encoding, bom, bytes, truncated, lines, text }`。失败抛 `EraFileError`（`HarnessError` 子类），code 为 `ERA_FILE_NOT_FOUND` / `ERA_NOT_A_FILE` / `ERA_NOT_ERB` / `ERA_READ_FAILED`。

#### `era_log_diagnose`

把一份 Emuera 日志变成**有界报告**：编码判定 → 解析 `# 环境信息` / `# 变体` 头部 → 分类每条 `警告LvN:路径:第M行:消息` → 提取致命块 → 按 kind / severity / identifier / file 汇总。

| 参数 | 类型 | 说明 |
|---|---|---|
| `path` | string（必填） | 日志绝对路径（`Analysis.log`、`emuera.log`、`YYYYMMDD-HHMMSS.log` 都行） |
| `maxDiagnostics` | number | 列出多少条诊断，默认 20，上限 100 |
| `snippets` | boolean | 是否引用每条诊断下的源码行（≤3 行 ×160 字符），默认 true |
| `maxBytes` | number | 本次读取上限，默认 `maxLogBytes`（4 MiB） |

**正文永不返回**，只回报 `outputLineCount` 与一句 `N body lines omitted (gameplay output)`——运行时日志里的口上与状态文本不能进模型上下文，更不能进 fixture。fatal 明细同样有界：最多 20 行、单条 240 字符，避免异常尾部的正文整段进入 canonical payload。

#### `era_profile`

只读扫一遍工程树，回答「我在看什么样的 eraTW 工程」：引擎 exe、`emuera.config` 摘要、`DIM.ERH` 里的变体三元组、ERB/CSV 规模、顶层目录布局、变量家族与 `.als`/`.csv` 枚举数、口上/魔改存在性、编码采样、以及从配置派生出的注意事项（懒加载、ERD、`_Rename` 等）。

| 参数 | 类型 | 说明 |
|---|---|---|
| `root` | string | 工程根绝对路径；缺省取 `config.gameRoot`，两者都空则报参数错误 |
| `maxDirectories` | number | 列出多少顶层目录，默认 10，上限 50 |
| `maxFamilies` | number | 列出多少变量家族，默认 12，上限 50 |
| `encodingSampleCount` | number | 编码抽样文件数，默认 30，上限 500 |

缺文件一律降级为空，**只有根目录不存在才报错**（`ERA_ROOT_NOT_FOUND`）。根外的 symlink/junction 与直接指向根外的 config/DIM/CSV 不会被跟随读取。

#### `era_symbols`

项目级符号索引。模型一次只读一个文件，回答不了「这个函数在哪定义」「谁在调它」「改名会断掉哪些调用点」——这个工具先扫全树建索引，再从索引回答。

索引 `.erb` 与 `.erh`（`ERB/` 存在就只扫它，否则扫给定根），读法与结构告警同源：先折叠 `{}` 续行块、跳过 `[SKIPSTART]`，再按**语句位置**判类型。因此：

- `CALL` / `JUMP` / `GOTO` / `CALLF` / `TRYCALL` / `CALLEVENT` 等按各自语义归类，`JUMP` 找的是 `@函数`、`GOTO` 找的是 `$标签`（两者目标类型不同，这是引擎的区分）。
- `CALLSHARP` 单独归为 `sharp`：目标是 `Plugins/*.dll`（或 `plugins/*.dll`）的 C# 插件方法，不是 `@函数`。每次构建索引时**只读扫描**带 `PluginManifest` 元数据标记的 DLL（单文件 ≤64 MB、最多 64 个；不加载、不执行），从元数据字符串用启发式推候选方法名（`ChatMethod` → `CHAT`，以及元数据 token 前缀 + 方法干，如 `AiKeyProtect` + `SealMethod` → `AIKEYSEAL`），命中的名字不算死引用。插件扫描不进逐文件缓存：替换或新增插件 DLL 后无需 `refresh`，下次调用即生效。
- `$标签` 按**所属函数**作用域匹配，两个函数各有一个 `$DONE` 不会被混为一谈。
- `PRINTL`/`PRINTFORML` 等原文语句、`PRINTDATA`/`STRDATA` 块内的内容一律不当代码，`#PRINTL` 字符画里的 `foo(` 不会被当成调用。
- `CALLFORM FOO{X}` 这类形成名只计数、不猜名字。
- `[[名字]]` 在词法分析前就被 `_Rename.csv` 换成数值文本，索引直接忽略它。

| 参数 | 类型 | 说明 |
|---|---|---|
| `action` | string（必填） | `stats` / `find` / `refs` / `list` / `unresolved` / `lint` |
| `name` | string | `find` / `refs` 的目标名，大小写不敏感（Emuera 默认忽略函数名大小写） |
| `root` | string | 工程根；缺省 `config.gameRoot`，再缺省会话工作区 |
| `kind` | string | `list` 过滤：`function` / `expression-function` / `expression-string-function` / `label` / `macro` |
| `namePrefix` / `pathPrefix` | string | `list` 的名字前缀 / 相对路径前缀过滤 |
| `limit` | number | 返回行数，默认 50（`list`/`unresolved`）、100（`refs`），上限 500 |
| `offset` | number | `list` 跳过的行数 |
| `refresh` | boolean | 忽略缓存，全部重读 |

**缓存**：按 `mtime + size` 逐文件缓存，第二次调用只 `stat` 不读文件；切换 `root` 会丢掉上一个工程的缓存，不会串答案。冷启动实测（4,396 文件 / 172 MB）约 5.3 s，热调用约 0.5 s。

**死引用口径**：`unresolved` 只报**语句级**死引用（`CALL`/`JUMP`/`GOTO` 指向不存在的目标，以及 `CALLSHARP` 指向没有任何插件 DLL 方法候选的名字）。表达式位上的 `ABS(`、`GROUPMATCH(` 是引擎内置函数，没有 ERB 定义，不算死引用——否则几千条内置函数会把真正的十几条死调用埋掉。

- `stats` 另报 `pluginDlls` / `pluginMethodCount` / `pluginDir`，有插件时文本追加 `plugins: N DLL(s) in plugins/ · M CALLSHARP method name(s) indexed`。
- `find` 对未命中的名字区分原因：「插件 DLL 提供」/「引擎内建」/「未定义」。
- `lint` 报三张加载期诊断表：**重复非事件函数**（同名 ≥2 定义、非 `EVENT*`；哪个定义生效取决于引擎加载顺序与文件系统排序，机器间可能不同）、**内建表达式函数名覆盖**（引擎加载时警告，`システム関数の上書きを許可する` 未开时直接拒绝；语句名定义合法，不查）、**零引用候选**（排除 `EVENT*`、引擎直调名 `SHOW_STATUS`/`USERCOM`/`COM<n>`/`COM_ABLE<n>`/`ABLUP<n>` 与 `#FUNCTION(S)` 表达式函数；定义文件含 `CALLFORM` 族语句的整文件静默）。候选 ≠ 死代码，删前先搜动态派发。`stats` 以一行 note 附三张表的全量计数。
- 实测（目标工程 `Emuera_skiaV19.0.1_x64.exe`，4,752 个 `.erb/.erh`，`plugins/` 4 个带 `PluginManifest` 的 DLL）：`CALLSHARP` 死引用 37 → 0，总死引用 69 → 32（其余为真实死引用）。

**不索引的东西**（v1 明确边界）：全局变量与局部变量、`_Replace.csv`、CSV/ERD/ALS 的下标名字。改名影响面目前只覆盖函数、标签、宏。

#### `era_identity`

只读报告当前身份，并可分类一个路径。**它不能修改身份**——身份由会话 preset 决定，模型无法自行提权。

| 参数 | 类型 | 说明 |
|---|---|---|
| `path` | string（可选） | 要分类的绝对路径；不传只报当前身份 |

返回 `{ mode, label, short, scope, gameRootConfigured, rootSource, resolvedRoot, personaRoots, path, pathKind }`。`pathKind` 为 `self` / `persona` / `outside`；`rootSource` 为 `config`（已配置）、`inferred`（从路径反推）或 `none`。分类只看**相对 `gameRoot` 的路径段**：绝对路径里恰好有「口上」不会把整棵树判反；目录段命中 `口上|kojo|koujou` 或文件名命中 `KOJO|EVENT_MESSAGE|CHARA_KOJO` 才算口上侧。

### 写入与撤销

#### `era_edit_erb`

按**行号区间**改一个 `.erb`，并保持原编码、原 BOM、原行尾写回；写前自动备份，写后回读校验，返回行级 diff。

| 参数 | 类型 | 说明 |
|---|---|---|
| `path` | string（必填） | `.erb` 绝对路径 |
| `startLine` | number（必填） | 1 起，与 `era_read_erb` 的行号完全一致 |
| `lineCount` | number | 替换几行，默认 1；`0` 表示插入 |
| `text` | string（必填） | 替换文本；空串表示删除这些行 |
| `dryRun` | boolean | 只校验不落盘（含 CP932 可编码性检查），默认 false |

保障（都有实测）：

- **编码保真**：UTF-8 仍 UTF-8、UTF-8-BOM 仍恰好一个 BOM、CP932 仍 CP932 且不加 BOM；UTF-16 直接拒绝。
- **不可编码就拒绝**：CP932 文件里写简体字/emoji 会报 `ERA_WRITE_UNMAPPED_CHAR` 并列出字符，不替换成 `?`。
- **CP932 字节级 splice**：对 `decode → encode` 往返不稳定的 CP932 文件，按行切分原始字节，只重编码实际改动的中间段，未改动行（含 NEC/IBM 重复映射字符）保持原始字节；无法安全映射时 fail-closed（`ERA_WRITE_ENCODING_DRIFT`）。
- **stale-source 守卫**：写入前按读取时记录的 SHA-256 校验源文件；若文件已被他处改动，拒绝写入（`ERA_WRITE_STALE_SOURCE`）。
- **写后回读校验**：写入后从磁盘回读并比对字节；不一致时自动回滚（恢复备份或删除新建文件）并报 `ERA_WRITE_VERIFY_FAILED`。结果新增 `sha256`、`verified` 字段，文本输出 `verified: sha256 … (read back from disk)`。
- **永远能回滚**：原字节复制到 `%LOCALAPPDATA%\dsh-era-harness\backups\<路径哈希>\<时间戳>-<随机>__<文件名>`，每文件留 5 份；备份失败则中止。
- **无改动不落盘**：编码后字节与盘上一致时返回 `unchanged: true`，不写、不备份。
- **原子写**：同目录临时文件 + `rename`；读到截断（>32 MiB）直接拒绝，避免写回时截掉文件尾；写入后编码字节超过 32 MiB 也拒绝。
- **不跟随链接写入**：目标若是指向别处的 symlink/junction，直接 `ERA_WRITE_FAILED`，避免把链接本身替换成普通文件。
- **结构告警不阻断**：按引擎口径读**逻辑行**（`{}` 续行块合并、`[SKIPSTART]`/`[IF_DEBUG]` 丢弃、`;!;`/`;^;` 后面仍是代码），块关键字只在**语句位**（逻辑行首 token）计数，`{}` 不算括号对、印字族语句里的括号当普通字符。
  - `IF/ENDIF`、`FOR/NEXT`、`WHILE/WEND`、`SELECTCASE/ENDSELECT`、`DO/LOOP`、`REPEAT/REND`、`TRYCATCH/ENDTRYCATCH` 与 `()`/`[]` 的**不平衡度变大**时返回 `warnings`（`kind: 'block' | 'bracket'`）；`{}` 续行块本身写错（未闭合/多余/嵌套/标记行带字）单独报（`kind: 'logical'`）。
  - **配对检查**（`kind: 'pair'`）：栈式扫描发现「计数平衡但交叉嵌套」（如 `IF…FOR…ENDIF…NEXT`）、错闭词、无开词的闭词与 `@函数`/EOF 前未闭合；按「新增」配对问题单独告警，已由块计数告警覆盖的标签不重复报。
  - 写入仍执行（修复一个已损坏的文件时，前后都不平衡是正常的）。
- **语义 lint 不阻断**（与结构告警同通道、同「相对恶化才报」规则——编辑没新增问题就不报）：
  - **字符串 `>=`/`<=`**：操作数呈字符串型（`"…"` 字面量 / `STR:` 族 / `RESULTS` / 返回 STR 的内建调用）时提示 vanilla Emuera 把字符串 `>=`/`<=` 当严格 `<` 求值（仅 EEv56-anontw/EEv57 修复），给出 `<`/`>`/`==`/`!=` 替代写法。`PRINT*` 原文行与 `PRINTDATA`/`STRDATA`/`DATALIST` raw 块整行跳过（`PRINTV`/`PRINTFORM` 的内插表达式不查，属已知盲区）。
  - **`#` 行位置**：函数体内出现于语句/`$`标签之后的 `#` 行（引擎原话「#行只能在函数声明后立刻使用」，且该行会被引擎忽略）；首个 `@` 前的文件级声明与函数头连续 `#` 行合法。
- **审批可见性**：跨身份或 `requireWriteApproval` 生效时，dsh 在工具体运行前暂停等用户批准；工具成功返回意味着审批已满足（审批 UI 不在工具输出里）。

失败码：`ERA_NOT_ERB` / `ERA_EDIT_RANGE`（行号越界，以 `ToolArgsError` 呈现）/ `ERA_EDIT_TOO_LARGE` / `ERA_WRITE_UNSUPPORTED_ENCODING` / `ERA_WRITE_UNMAPPED_CHAR` / `ERA_WRITE_STALE_SOURCE` / `ERA_WRITE_ENCODING_DRIFT` / `ERA_WRITE_VERIFY_FAILED` / `ERA_WRITE_FAILED`。

#### `era_list_backups` / `era_undo_edit`

备份列表与字节级撤销。

| 工具 | 参数 | 说明 |
|---|---|---|
| `era_list_backups` | `path`（必填）、`limit`（1–10，默认 5） | 新的在前；返回 `{ path, count, backups, writeLog }`，每行 `时间 \| 字节数 \| 路径`；`writeLog` 是该文件最近 ≤limit 条审计行（时间 \| write\|restore \| 字节 \| sha256 前 12 位 \| 备份路径），来自备份根的 `write-log.tsv`——每次成功写入/恢复各记一行，≥2000 行自动砍半，日志失败不影响已验证写入 |
| `era_undo_edit` | `path`（必填）、`backupPath`（可选） | 缺省恢复最新备份；恢复前先把当前文件备份，所以撤销可再撤销 |

恢复是**读原始字节、临时文件 + rename 写回**，不重新解码/编码，CP932、BOM、CRLF 都逐字节还原；恢复后同样做回读校验并返回 `sha256`、`verified`。只接受该文件自己的备份目录内的普通文件；路径逃逸、symlink 指向目录外、文件名不匹配都返回 `ERA_BACKUP_INVALID`，目标本身是 symlink 时也不会把链接替换掉。

### 离线参考

#### `era_reference` / `era_search_reference`

**完全离线**的 Emuera 指令手册：内置 **410 条**快照（`emuera.sk.doc@ab05a985`，初版 2026-10-27、2027-01-01 增量同步），原始名字索引 740 个，经权威名清洗后可解析 **716** 个。写 ERB 前不确定参数顺序、位置规则或哪个引擎支持，先查这里。

| 工具 | 参数 | 说明 |
|---|---|---|
| `era_reference` | `name`（必填） | 名字大小写不敏感，`#`/`@` 前缀可有可无；返回签名、覆盖名字、语义与示例；未命中给最多 5 个相近名字 |
| `era_search_reference` | `query`（可选）、`limit`（1–50，默认 8） | 按名字/标题/正文检索，同页最多占 2 个结果位；省略 `query` 返回目录（前 300 个名字） |

条目正文上限 4,000 字符、单条渲染最长 4,165；目录 3,420 字符。数据许可 **CC BY-NC 4.0**，与代码许可分离，详见 [`NOTICE-reference.md`](./NOTICE-reference.md)。

**内建名表兜底**：快照未命中时，用 emuera-lsp（MIT，见 [`NOTICE-emuera-lsp.md`](./NOTICE-emuera-lsp.md)）的内建名表（331 个内建函数 + 315 个内建语句名）确认该名字是否为引擎内建：

- `era_reference` 输出新增 `builtin` 字段（快照命中时为空串）；命中内建表时文本追加「内建表确认：…」（返回类型、参数个数，或规范语句名），并提示快照不是上游全量。
- `era_search_reference` 零命中且查询正好是内建名时，在结果末尾附一句内建确认；目录视图加「内建表兜底」行。
- 兜底只有 core-vm 注册表元数据，没有文档正文、不含 EM+EE 扩展指令；有快照条目时始终以快照为准。

#### `era_knowledge` / `era_search_knowledge`

**8 条精选**纪律/机制知识（编码纪律、更新合并、口上结构、工程结构、主流程、OBJ/QoL、版本迁移、语法指令；快照 2026-10-28）。只讲机制与纪律，**不替代**指令手册。

| 工具 | 参数 | 说明 |
|---|---|---|
| `era_knowledge` | `id`（必填） | 返回铁律 + 反模式（症状→根因→修法）+ 完整说明；id 打错时返回明确未命中 + 全量目录 + `available` |
| `era_search_knowledge` | `query`（可选）、`limit`（1–8，默认 8） | 按 id/标题/tags/摘要/正文加权检索；省略 `query` 返回 8 条目录 |

最长条目渲染 4,338 字符，目录 1,748 字符。许可与溯源见 [`NOTICE-knowledge.md`](./NOTICE-knowledge.md)。

### 引擎与自测

#### `era_game_start` / `era_game_control`

这是旧 era harness 的 **CliDebug 实时调试通道**，不是 dsh 的 headless one-shot：

- `era_game_start` 先解析工程根（`gameRoot`，未配置时用当前会话工作区）并做引擎候选检查；**进程创建前转人工审批**，理由写明工程根及其来源。批准后把真实 Emuera 作为 dsh 后台 job 拉起，等待 `hello`/`ready`，stdout/stderr 进入 job 输出环。可选参数：`exe`（指定引擎 exe）、`args`、`handshakeTimeoutMs`、`hideWindow`（握手后隐藏该 PID 的全部可见顶层窗口，快照返回 `window` 状态）。快照带 `observedAt`，`recentOutput` 只保留 ≤16 KB 尾部（不再把 4 MB 环整段灌进上下文）。
- **会话归属与配额**：每个会话记录所属 agent（`exec.agent.id`）；控制调用默认只能解析本 agent 的会话，未给 `jobId` 且本 agent 有多个会话时，错误会列出可用 jobId；每 agent 最多同时持有 3 个会话，超限拒绝并列出已有 id；agent 销毁（`agent/disposed`）或插件卸载（`ctx.effect`）时自动优雅关闭其会话；启动失败路径仍「失败即弃」（移除注册表 + dispose + kill job）。
- `era_game_control` 在**已授权会话**内发送 `status` / `screen` / `state` / `buttons` / `log` / `input` / `click` / `key` / `debug` / `quit`（参数：`jobId?`、`action`、`actions?`（最多 10 项批量）、`text?`、`index?`、`key?`、`expr?`、`lines?` 1–1500、`hideInfo?`、`timeoutMs?`）。
  - **动作后回读**：`input/click/key/debug` 动作后自动读一次实时 `state`，返回 `stateAfter { waitingFor, state, isWaitInput, inputType, alive, moved, readAt }`；`moved=false` 表示等待态与动作前相同（动作可能未生效），会附 note 提醒先用 `screen/state` 确认，不要盲目重发。文本渲染同时输出 `<state-after moved="…" alive="…">…</state-after>` 标签。
  - **超时降级**：交互命令超时不再让整次调用失败，而是返回快照 + 实时状态，标 `timedOut:true`、`settled:false` 并附 note；纯只读命令（`screen/state/buttons/log`）超时仍抛错。
  - **增量输出**：控制结果只回「上次控制调用之后新增的 stdout」（`outputDelta`，≤16 KB，截断时全文落盘到 `outputDeltaPath`）+ 快照里的 ≤16 KB 尾部；`resultSummary` 超过 64 KB 时截断并把全文写到 `resultPath`。
  - **未读不重发**：上次控制调用之后若有新的 `dialog`/`wait` 事件到达，交互动作不会发送，而是先把该事件放进 `pending` 返回（`settled:false`）；下一次调用再执行动作。`actions` 批量在首项为交互动作时也先做同一守卫。
  - **失败现场**：读命令/交互命令失败时，错误消息追加 `[失败现场]`（会话是否存活、引擎输出尾部、stderr 尾部；启动失败另附命令行），并保留原错误码。
  - `quit` 走干净退出并返回日志尾部（`logTail`，≤4 KB）与工作目录 note；已退出的会话会自动从注册表移除。
  - 只读动作回传引擎结果与最近事件；`actions` 批量结果放在 `results[]`（每项含 `action/ok/settled/resultSummary/stateAfter/timedOut/pending/logTail/notes`）。
- 启动本身不是只读操作：引擎可能读取工程文件，并可能写 sav、日志或懒加载缓存。引擎路径仍受工程根 guard 保护，根外 exe 硬拒。
- 进程级冒烟覆盖：握手返回 `hello`/`ready`，等待 `wait` 事件后可查询 `state`、`screen`、`buttons`、`log`；`quit` 后退出码 0，无孤儿进程。启动仍处在 `Initializing` 时请求 `log` 可能触发引擎侧异常，客户端会以命令失败返回，不挂住会话。
- 协议层补强：每个保留事件带单调递增 `seq` 与 `at`；`waitForEventAfter(predicate, afterSeq, timeout)` 只接受 epoch 之后的事件，避免旧事件满足新的等待；`send()` 在 stdin 已关闭/进程已退出时抛 `ERA_ENGINE_SESSION_ENDED`（不再静默丢命令）；未换行的单行缓冲超过 1 MB 时截断并保留末尾 1000 字符；`recentStderr()` 有界保留 stderr 尾部；`quit()` 清理宽限定时器。
- 图像附件范式：`src/domain/engine/imageAttach.ts` 提供 `attachPngImage()`（探测 `attachments` 存储 → `llm.resolveModelInfo().inputModalities` → 媒体类型/字节/像素/边长限额 → `saveImage`，任一层失败只回 note 不抛错），已有单测；**尚未接入任何截图生产者**（当前无视觉观察能力）。

#### `era_selftest`

一次有界的「拉起引擎 → 隐藏窗口 → 自动测试 → 退出 → 出报告」。走 dsh 后台 job（kind `era-selftest`），进程创建前仍需人工审批。

| 参数 | 说明 |
|---|---|
| `scenario` | `compile`（解析模式 + `Analysis.log` / `debug/console.log`）/ `boot`（握手、就绪、screen/log）/ `smoke`（一次交互）/ `fuzz`（按 seed 随机 N 步） |
| `steps` / `seed` | fuzz 步数（1–200，默认 12）与种子（默认 1） |
| `allowProgress` | `smoke` / `fuzz` 必填 `true`：会点击/输入，可能推进剧情并写 sav；默认在隔离副本里写 |
| `hideWindow` | 默认 `true`；`boot/smoke/fuzz` 等握手后隐藏，`compile` 用 2 次 ×45s 长轮询等窗口；隐藏失败会进检查项 |
| `isolate` | 默认 `smoke`/`fuzz` 为 `true`，`compile`/`boot` 为 `false`；`true` 时先复制到临时目录再跑。隔离副本默认排除 `debug`，副本内 `console.log` 由本次编译生成并随副本删除；`isolate=true` 仍是最干净的基线对比场地 |
| `keepCopy` / `copySaves` | 保留隔离副本 / 把 `sav` 一并复制；默认都关闭，保持干净标题 |
| `exclude` | 可选，最多 20 个相对 `gameRoot` 的路径/目录前缀；只对隔离副本生效，非空时自动 `isolate=true` |
| `baseline` | `compile` 的基线模式：`auto`（默认）/ `record` / `compare` / `off` |
| `failOnNew` | `compile` 新增诊断的失败阈值：`severe`（默认，Lv1/Lv2）/ `any` / `none` |
| `timeoutMs` | 默认 120000，上限 600000 |

报告含逐项 `checks`、诊断摘要（末 50 条 / `diagnosticsTotal`）、最近动作、输出尾部、退出码、窗口状态，以及 `isolation` / `baseline` / `diagnosticsSource` / `diagnosticsPath`；发生动作校验重试时另有 `retries` 与说明 note。

- **动作生效校验（smoke/fuzz）**：每个交互动作前后各取一次 `state` + `screen` 快照；**只有等待态与画面同时不变**才判定输入可能丢失，同一动作有界重试最多 2 次，每次重试在 `actions` 轨迹里留 `note: 状态与画面均未变化，重试 …`，总次数写入 `report.retries`；重试后仍无变化时在 `note` 说明（不新增失败检查，因为有些动作本身就不改变界面）。只看等待态不够：引擎忙时仍保留上一次等待态。
- **事件 epoch**：`ready` 等待优先走 `waitForEventAfter(predicate, 0, timeout)`，只接受序号在 epoch 之后的事件，避免事件环里的旧事件误满足新的等待。
- **完整诊断源**：`Analysis.log` 存在 9999 条上限；引擎的 `debug/console.log` 不受此限。`compile` 在文件存在且诊断更多时优先使用 console 转储，基线按完整记录保存，不再误标 `truncated`。
- **非隔离第二次编译**也会读取本次覆写后的 `debug/console.log`；隔离副本仍是最干净的基线对比场地。
- **`exclude` 不解决 9999**：排除目录只能缩短复制范围或去掉特定噪声；核心 ERB 自身警告量超过上限时，仍需以 console 完整转储为准。
- `smoke` 与 `fuzz` 默认隔离；隐藏窗口后 `state/screen/input` 仍可用，退出码 0，无残留进程。
- **不是真无头**：`--CliDebug` + `ShowWindow(SW_HIDE)` 仍是带窗进程，依赖交互式桌面；真无头 `--ewp` 的输入面尚未摸清。
- **窗口隐藏的两个坑**：冷启动副本在进程刚创建时可能还没有窗口；`Get-Process` 在部分 Windows/MSYS 环境会挂起。现已改用 `GetProcessById` + 长轮询，runner 宽限 30s。
- 手动真机脚本：`node scripts/selftest-smoke.mjs --scenario smoke --exe <exe> --game-root <dir> --allow-progress`；`smoke/fuzz` 默认隔离，`compile --isolate --baseline record` 可建完整基线（`debug/console.log`），`--baseline compare` 做完整比较。

#### 引擎工具操作要点与已知陷阱

- **先看 `stateAfter` 再决定下一步**：交互动作返回的是「动作后此刻」的等待态；`moved=false` 只说明等待态没变，不代表动作一定失败（例如点了不改变状态的按钮），也不代表可以重发——先用 `screen`/`state` 确认。
- **超时不等于失败**：交互动作超时会得到 `timedOut:true`、`settled:false` 与实时状态；引擎可能仍在处理，等一会儿再 `state/screen`，不要立刻重复输入。
- **未读事件优先**：如果上次调用之后引擎主动发了 `dialog`/`wait`，下一次交互会被跳过并返回 `pending`；读完该事件后再次调用即可，不会把第二次输入敲进未被询问的界面。
- **`click` 下标 0 基**：来自 `buttons` 返回的顺序；`input` 文本 ≤1000 字符；`debug` 是 ERA 表达式且 ≤500 字符；`screen`/`log` 的 `lines` 为 1–1500。
- **`hideWindow` 不是无头**：它是 `ShowWindow(SW_HIDE)` 的 B 路线，窗口对象仍在、依赖交互式桌面；真无头 `--ewp` 尚未接入。
- **上下文体积**：控制结果不再重发整个输出环；需要完整历史输出时用 `job_output`，被截断的 `resultSummary`/`outputDelta` 会在 `resultPath`/`outputDeltaPath` 给出临时全文路径（`%TEMP%\dsh-era-harness\<jobId>\`）。
- **多会话**：一个 agent 最多同时持有 3 个引擎会话；同一 exe 仍只能启动一个。未给 `jobId` 时若本 agent 有多个会话，报错会列出可用 id；其他 agent 的会话不可控制。
- **`smoke`/`fuzz` 的 `retries`**：出现重试说明动作后等待态与画面都没变；若真实引擎持续如此，检查是否点到了无效按钮或输入未被接受。
- **已知未做**：视觉截图/图像附件（仅提供 `imageAttach` 范式模块与单测）；真无头 EWP；Windows 键鼠注入。

### 引导与教程

- **内容层**（`src/guide/data/`，零 Node 依赖）：34 篇文章（入门通用 9 / 口上线 6 / 本体线 6 / 流程与进阶 5 / 常见问题 8）、30 条术语、4 组手册导读、8 条知识白话、17 条功能导览、6 条示例句、7 条出处。全部**原创摘要 + 注明出处**，不转载教程原文、不收录模板 ERB、不写死游戏/引擎版本；边界见 [`NOTICE-guide.md`](./NOTICE-guide.md)。
- **`era_guide` 工具**：`era_guide({ action?: 'list' | 'read' | 'search', id?, query?, category? })`，只读；省略 `action` 时按 `id` / `query` 推断；`category` 可取 `basics` / `kojo` / `self` / `workflow` / `faq`；未知 `id` 返回相近条目建议。
- **`era-guide` 运行时技能**：要求模型先声明「只讲解，不改文件」、先 `era_guide` 再白话讲解。
- **`/era-help` 命令**：静态速查卡，不唤醒模型。`/` 菜单实测只在 Era 会话出现 `era-help` 与 `era-guide`，标准模式没有。

### 三项大工程

#### 一键更新 eraTW

- **来源**：`gitgud`（默认；`https://gitgud.io/api/v4/projects/era-games-zh%2Ftouhou%2Feratw-sub-modding` 的 `repository/archive.tar.gz?sha=develop`）或 `local` 本地目录 / `.tar.gz` / `.tgz`（`localPath` 给定时自动用本地源；`.zip` 暂不支持并报可读错误）。
- **状态**：`<gameRoot>/.era-harness/update-state.json`（`schemaVersion: 2`，记录上次上游的相对路径、大小与 sha256、来源、`appliedAt`）；只 hash 合并路径集合，不遍历全目录。
- **保护**：`.era-harness/`、`_备份/`、`sav/`、`debug/`、`.git/` 不参与写入/删除；拒绝绝对路径、`..`、盘符、UNC、符号链接逃逸；上限 50000 文件 / 单文件 200 MB / 总计 6 GB。
- **冲突**：`local-modified` / `deleted-locally` / `local-created` / `deleted-upstream`；`era_update_apply` 未给 `resolutions: { [path]: 'mine' | 'theirs' }` 时返回 `ERA_UPDATE_NEEDS_RESOLUTION`；`expectedPlanHash` 不符返回 `ERA_UPDATE_STALE_PLAN`。
- **备份/回滚**：应用前写 `<gameRoot>/_备份/update_backup_<YYYYMMDD>_<HHmm>_<branch><version>/`（`manifest.json`、`state-before.json`、`files/`）；`era_update_rollback` 默认最近备份，支持 `dryRun`；锁 `.era-harness/update.lock` 防并发。
- **审批**：`era_update_apply` / `era_update_rollback` 只要非 `dryRun`，即使权限全开也**始终弹审批**；`era_update_check` 与 `dryRun` 不弹。Era 工作台「游戏更新」板块只填提示词，不直接写盘；v1 不提供 `/era-update` 命令（用板块提示词或直接对 AI 说）。

#### 专属知识库

- 位置：`<工作区>/.era-harness/knowledge/<slug>/`（`slug` 匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`）：`kb.json`（`name`、`indexFile`、`shards`、`updatedAt`、`enabled`、可选 `gameVersion`）、`index.md`（一行一条：`- [主题] 结论/要点 — 出处相对路径:行号`）与可选分片 `*.md`。
- 工具：`era_kb_list({ workspaceRoot? })`、`era_kb_read({ name | slug, file?, startLine?, lineCount?, maxBytes? })`（默认读 400 行、单次最多 4 MiB）、`era_kb_scaffold({ name, slug?, gameVersion? })`。`scaffold` 走写盘审批（逐条确认模式会问；权限全开不问），只允许写工作区/`gameRoot` 的 `.era-harness/knowledge/` 子树。
- 注入：每轮在 Era 会话系统提示追加 `## 专属知识库索引（参考，不是铁律）`，仅 `enabled !== false` 的库，总 UTF-8 字节上限 **4096**（安全截断并标「…（已截断）」）；无库或读失败返回空串；非 Era 会话不注册该段。更新器不会覆盖 `.era-harness/`。
- 管理：Era 工作台「专属知识库」板块提供「填入新建模板 / 填入查看已有 / 填入带库提问」提示词卡，由 AI 调对应工具；没有自定义表单、列表或开关 UI。

#### 全局记忆

- 位置：`<DSH_HOME>/era-harness/global-memory.json`（`DSH_HOME` 未设时 `~/.dsh`）；原子写（临时文件 + `rename`）；损坏文件会备份为 `.corrupt-<stamp>` 后从空开始，不静默丢。
- 上限：**50 条**、每条 **200 字**（按 Unicode code point 计），注入上限 **4096 字节**（按条目累加，首条超限时 UTF-8 安全截断）。
- 工具：`era_memory({ action: 'list' | 'add' | 'update' | 'remove', id?, text? })`；重复文本幂等；不写工程目录、不进入写盘审批。配置 `globalMemory: false` 后工具返回 `ERA_MEMORY_DISABLED` 且不注入。
- 注入：只在 Era 会话系统提示追加 `## 用户长期记忆（参考，不是铁律）` + `- <text>`；非 Era 会话没有该段。管理：Era 工作台「全局记忆」板块提供「填入：列出记忆 / 记住一条 / 修改记忆 / 删除一条」提示词卡。

## Era 工作台

客户端插件 UI（B 路线，`src/client/` → 单文件预构建 `lib/client.js`，40 modules / 约 255 KB，零外部依赖、不压缩）。**所有会话组件第一行按 `agentPreset ∈ {era, era-persona, era-unrestricted}` 门控**，非 Era 或未知值直接返回 `null`（零 DOM、零定时器）；不注册设置页区块、引导账本、action-cards 或右栏全局入口。**外观皮肤同样只在 Era 会话挂载时生效**：`data-era-skin` 属性由 Era 会话表面在挂载时写入、卸载时清除，切回标准模式后 `<html>`/`<body>` 不残留任何皮肤属性，宿主界面保持原样（只记住用户显式选过的皮肤，等下次进入 Era 会话再套用）。

- **首启弹窗「Era 第一次见面」**：本机第一次在会话中选中任意 Era 模式时弹一次；五步（认识 / 三种模式 / 游戏目录 / 两条路线 / 示例句）；焦点陷阱、Esc、背景 `inert`、关闭后焦点归还；完成/关闭写 `localStorage['dsh-era-harness.guide.v1']`，不再自动弹。
- **每次开始对话的轻提示**：Era 会话输入区上方短暂显示「新手引导 · 重新打开新手引导」，约 8 秒自动消失，可手动关闭；点击强制重开弹窗（不重置完成态）。Era 工作台顶部也可重新打开。
- **空会话起手区**：`Era 工作台` + 至多 3 个短示例胶囊（读工程 / 写口上 / 看日志），点击只**预填草稿、不发送**；有引用芯片时走 `captureInsertion + insertText`，任何路径都不调用 `submit`。
- **输入区「Era 工作台」按钮 → 右栏「Era 工作台」页**：
  - 顶部状态条：模式 / 身份 / 写盘审批 / 工作区。
  - 五个板块：总览 / 上手指南 / 专属知识库 / 全局记忆 / 游戏更新。
  - 上手指南内分：文章（分类筛选 + 搜索）/ 术语表 / 手册导读 / 知识白话 / 功能导览。
  - 知识库 / 全局记忆 / 游戏更新各有步骤说明、边界提示与快捷提示词卡片（只填输入框或复制，不直接写盘）。
  - 每篇文章底部「我还是听不懂，请详细解释」：预填含文章标题的解释模板，不发送。
- **视觉系统**：`ensureEraStyles()` 向 `<head>` 注入唯一 `#era-harness-ui-styles`（无 `document` 环境安全 no-op），样式挂在 `.era-ui` 作用域。颜色分三层：`.era-ui` 把 `--era-*` 语义变量映射到宿主 `--dsw-alias-*` token（`host` 皮肤，亮/暗自动适配；暗色块只覆盖对比度敏感的 12 个变量）；三套角色皮肤（`reimu-night` 博丽 · 朱夜 / `reimu-day` 博丽 · 本殿白 / `marisa-night` 魔理沙 · 星夜）通过 `:root[data-era-skin="…"] .era-ui, body[data-era-skin="…"] .era-ui` 整层覆盖全部 38 个 `--era-*` 变量；组件只消费 `color.*` / `--era-*`，除 `styles.ts` 外不出现裸宿主 token。`styles.ts` 的 `color` 对象统一指向 `--era-*`（带宿主 fallback），inline 样式与 class 共用同一套变量；`radius.*` / `font.*` 同样先走 `--era-radius-*` / `--era-font` / `--era-mono`（`.era-ui` 映射宿主 `--dsw-radius-*` / `--dsw-font-*`，三套皮肤共用宿主圆角与字体）。主按钮用 `--era-primary-bg` / `--era-primary-fg`（host 下即宿主对比安全 token），交互强调文字用 `--era-accent-ink`，强调色 `--era-accent` 只做发光/软底/焦点。`.era-workspace` 用容器查询，窄侧栏（≤560px）自动切顶部横向导航。
- **外观皮肤切换**：工作台顶栏右侧的皮肤按钮（色板圆点 + 当前皮肤名 + 下拉箭头，`aria-haspopup="listbox"` / `aria-controls` 指向菜单；菜单项 `role="option"`，窄宽度只显示色板圆点与箭头）与首启弹窗底部「外观」一行（四个 chip）都可切换；键盘打开时聚焦当前选项，↑/↓ 循环、Home/End 跳转，Esc 关闭并把焦点还给触发按钮，选中后焦点也回到触发按钮。默认 `host` 跟随宿主，选择存 `localStorage['dsh-era-harness.skin.v1']`（**只存显式选择**，选回 `host` 时删除键；非法/读不到按 `host` 处理；内存中的选择优先于存储，写存储失败时本次会话仍生效）。切换即时生效：根节点与 `body` 的 `data-era-skin`、皮肤菜单 `data-active`、角色纹章（`EraBrandMark`，随皮肤切换为三横线 / 鸟居 / 星形自绘 SVG）同步更新。皮肤配色为自绘、与东方 Project 官方无关联（见[许可与第三方声明](#许可与第三方声明)）。
- **非 Era 模式隔离**：皮肤属性只在 Era 会话表面挂载期间存在（`useEraSkinSurface` / `useEraSkinControl` 通过引用计数申请与释放，最后一个 Era 表面卸载即移除属性）；全局槽 `DetailSection` / `ActivationNote` 根节点显式带 `data-era-skin="host"`，被皮肤选择器 `:not([data-era-skin="host"])` 豁免，所以插件详情页/启用条在 Era 会话里也保持宿主配色；`index.ts` 激活时不写任何皮肤属性。
- **`plugins.detail.section`**：仅本包详情页的「怎么用（五分钟上手）」四步区块。
- **`plugins.bundle.activation`**：启用后引导条（`查看详情` / 关闭），只按本包 key 显示。

## 开发

> 下列 `scripts/` 与 `dev.patch.yml` 是源码仓库开发辅助物，不进入发布包；从已安装包使用工具时不需要它们。

```sh
npm install
npm run typecheck    # tsc -p tsconfig.test.json（含测试）
npm test             # node --test，无需 tsx
npm run build        # 产出 lib/（host + client 打包为单文件 lib/client.js）
npm pack --dry-run   # 检查 bundle 会带哪些文件

# 语料闸（可选）：拿真实工程验证结构告警与符号索引不误报
ERATW_GAMEDIR=/path/to/eraTW npm test
```

> 语料闸没有设置 `ERATW_GAMEDIR` 时是**跳过**，不是通过——本仓不存游戏文本，语料只能在作者本机。两个闸门各管一件事：结构闸断言「块不平衡 0、`{}` 错误 0、括号噪声 ≤2%」，符号闸断言「非事件函数无重名、死引用占比 <0.5%、形成名与 `$标签` 都被识别」。

主题回归由 `test/theme.test.ts` 覆盖（无需本机安装 dsh）：宿主 token 实测值固化在 `test/fixtures/dsh-theme-tokens.json`（来源 `@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css`，dsh `0.3.0-rc.5`，2026-12-28 采集，亮/暗各 129 个已解析 token）；断言 `.era-ui` 映射、三套皮肤块完整性与选择器成对、`radius.*` / `font.*` 走 `--era-*` 层、`applyEraSkin` 属性/存储/引用计数行为（含内存选择优先于失败存储）、5 个主题（host 亮/暗 + 三套皮肤）× 41 组文字-背景配对的 WCAG 对比度 ≥ 4.5，以及源码守卫（仅 `styles.ts` 可含 `--dsw-` / `rgba(0,0,0`，禁用 `label-on-color` 与 `brand-primary` 配对，皮肤属性只由 Era 门控组件申请，首启弹窗遮罩带 `.era-ui` 使 `--era-mask` 可解析，激活 chip 计数不做透明度淡化）。宿主升级后重采 fixture 即可复核。

开发期也可以不构建：`--patch` 的插件行可以直接指向 `.ts` 源文件（Node 类型剥离），前提是只用可擦除语法——`tsconfig.json` 已开 `erasableSyntaxOnly` 兜住这条。

### 免安装冒烟（`--patch`）

```sh
node scripts/make-dev-patch.mjs      # 生成 dev.patch.yml（已 gitignore）
npx @deepseek-ai/dsh web --patch "<本目录绝对路径>/dev.patch.yml"
```

生成的 `dev.patch.yml` 把工具行写成了 `file:///…` URL，**不要手改成 Windows 路径**：preset 里嵌套的行不会被 dsh 转成 file URL，裸路径会让整条模式**静默消失**（无报错、日志也看不见）。

### 无头快速验证（真实工程）

dsh 自带 one-shot 入口：`dsh --profile headless "<task>"`。它不打开端口、不启动 Web UI，任务完成后退出；进程 cwd 就是本次会话的 workspace。源码仓库提供一个只读冒烟脚本：

```powershell
pwsh -NoProfile -File .\scripts\headless-smoke.ps1 `
  -GameRoot 'D:\path\to\your\eraTW-project' `
  -NodeExe 'D:\path\to\dsh-runtime\node.exe' `
  -DshBin 'D:\path\to\dsh\lib\bin.js'
```

脚本参数：

- `GameRoot`：本机 eraTW 工程绝对目录（只读冒烟）
- `ErbFile`：缺省取 `ERB\初期設定.ERB`
- `NodeExe` / `DshBin`：本机 dsh 运行时的 Node 24 与 `lib/bin.js` 启动器路径
- `PermissionMode`：`read-only`；同时 `--approval-policy never`
- 任务：`era_identity` + `era_profile` + `era_read_erb` 各一次

脚本会生成一个临时 `--patch`，把**已构建的** `lib/index.js` 挂进 headless profile，写入 `gameRoot`，然后在真实工程目录里启动 dsh。headless 的 workspace 是进程 cwd，不是 Web 工作区列表；脚本不会把目录写入 Web 的 workspace 存储。headless profile 默认不加载本 bundle，也不会读取 Web 保存的登录态；脚本只在临时 patch 里恢复凭据行，不修改 profile 文件。若尚未构建，先执行 `npm run build`。直接跑裸 `dsh --profile headless` 且环境里没有 `DEEPSEEK_API_KEY` 时，会得到 `MISSING_CREDENTIAL`；这是 headless 的既存设计，不是插件错误。

### 环境前提

- 单元测试与构建在 Node 22 上可跑（2026-12-28 实测 Node 22.23.4 / npm 10.9.9）。
- dsh CLI（`0.3.0-rc.2` 起）要求 **Node `^24.22.3 || >=26.13.1`**；低于要求会报 `EBADENGINE`（实测 24.21 仍可运行，但建议对齐）。跑 dsh 时请把自带 Node 24 放到 PATH 最前；系统 Node 22 不适合跑 CLI。
- `dsh plugin add` 需要 PATH 里有 pnpm（可用 dsh 自带那份垫片）。
- 平台：Windows 10/11 为完整支持；`era_selftest` 的隐藏窗口依赖 Windows，非 Windows 返回 `unsupported`。`era_game_start` / `era_game_control` 需要本机 `Emuera.exe`；只读、编辑、符号与日志工具不依赖平台。

## 发布与分发

本包是标准 dsh bundle：`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，`dsh.client.platform` 为 `web`。`files` 只带运行所需内容——`lib/`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`、`README.md`、`CHANGELOG.md` 与六份 `NOTICE-*.md`（`reference` / `knowledge` / `emuera-lsp` / `erabasic-analyze` / `emuera-em` / `guide`）；`LICENSE` 由 npm 打包时自动包含。

| 渠道 | 地址 / 标识 | 说明 |
|---|---|---|
| GitHub 公开仓库 | <https://github.com/1438998005/dsh-era-harness> | 源码、issue、版本记录 |
| GitHub Release | <https://github.com/1438998005/dsh-era-harness/releases> | 当前公开安装渠道；最新已发布 **`v0.4.0`**（资产 `dsh-era-harness-0.4.0.tgz`，910,651 bytes，sha256 `bf040fd93fea12f6c0e36af6fb492124ba152d4def495371815936c70ad0e0c8`） |
| npm 公共包 | `dsh-era-harness` | 暂未发布（npm 发布受 2FA 限制）；不要用 registry 安装 |
| dsh 插件市场 | 无内置 | dsh `0.3.0-rc.2`（实测 2026-12-14）仍没有官方插件索引；实验性 Discover 只读取用户自建索引 |

发布流程（维护者手动执行，本地脚本 `scripts/release.sh`）：

1. `bash scripts/release.sh --dry-run`：typecheck → test → build → pack 验货，不 commit / tag / push。
2. `bash scripts/release.sh`：上述校验后本地提交、打 tag `v<version>`、推送并等待 GitHub Actions；`.github/workflows/release.yml` 在 tag 推送时重新 `npm ci` / typecheck / build / `npm pack`，用 `RELEASE_NOTES.md` 创建 Release 并上传 `dsh-era-harness-<version>.tgz`，最后回下载资产校验内容。

打包复验：

```sh
npm pack --dry-run --json
npm pack
```

从 GitHub Release 安装时，dsh 会按 `engines.dsh`（`>=0.2.0 <0.5.0`）检查兼容性，并以精确版本写入 profile。Git 源码安装必须固定到完整 40 位 commit，且需要作者提供 `prepare`、用户开启 `allowBuilds`；当前不作为推荐路径。版本号见 `package.json`（`0.5.0`，源码；公开 Release 仍为 `v0.4.0`，`v0.5.0` 由 tag 触发发布），变更记录见 [`CHANGELOG.md`](./CHANGELOG.md)。

## 许可与第三方声明

**插件代码**采用 **MITNC-1.1**（MIT + No Capture，上游 `the-shop/mitnc` 的 `v1.1`；SPDX 标识 `LicenseRef-MITNC-1.1`），完整文本与范围声明见 [`LICENSE`](./LICENSE)。要点：

- 它**不是**「MIT + 非商业（NonCommercial）」。MITNC 的 NC 指 **No Capture**：行为式排除两类 Controlled Group（Asymmetric Research Restriction / Asymmetric VIP Gating），非排除方可以商用、fork、转售。
- 属于 **source-available**，不是 OSI 开源许可；许可含领域排除条款并保留文本与数据挖掘权，若需与 GPL / AGPL 等其他许可的代码合并或再分发，请先自行评估兼容性。
- 分发或再发布时须保留完整许可文本、SPDX 标识与版权声明。
- 历史说明：`0.3.0` 起代码许可由项目自写的 MIT-NC 升级为 MITNC-1.1；此前以 MIT-NC 发布的副本（`v0.2.0` 及更早）仍按 MIT-NC 授权；`v0.1.0` / `v0.1.1` 仍为 Apache-2.0。`package.json` 的 `license` 字段写作 `SEE LICENSE IN LICENSE`，以 `LICENSE` 正文为准。

**分层许可**（数据与第三方组件不按代码许可再分发）：

| 范围 | 许可 / 性质 | 声明 |
|---|---|---|
| 插件代码（`src/`、`scripts/`、构建配置等） | MITNC-1.1（SPDX `LicenseRef-MITNC-1.1`） | [`LICENSE`](./LICENSE) |
| 内置 Emuera 指令手册快照（`src/domain/reference/data/`，源自 `emuera.sk.doc`） | CC BY-NC 4.0 | [`NOTICE-reference.md`](./NOTICE-reference.md) |
| 内嵌知识条目（8 条，其中随上游 CC BY-NC 4.0 的内容按原许可） | CC BY-NC 4.0 | [`NOTICE-knowledge.md`](./NOTICE-knowledge.md) |
| ERB 逻辑行读取口径与内建名表数据（emuera-lsp） | MIT | [`NOTICE-emuera-lsp.md`](./NOTICE-emuera-lsp.md) |
| 块嵌套配对告警规则（erabasic-analyze） | MIT OR Apache-2.0（按 MIT 署名） | [`NOTICE-erabasic-analyze.md`](./NOTICE-erabasic-analyze.md) |
| `CALLSHARP` 插件目录 / `PluginManifest` / 方法名查找语义（Emuera.EM/EE） | Emuera 许可；仅行为重实现，未复制源码 | [`NOTICE-emuera-em.md`](./NOTICE-emuera-em.md) |
| 引导与教程内容 | 原创摘要 + 出处说明 | [`NOTICE-guide.md`](./NOTICE-guide.md) |

本包不携带游戏脚本正文、台词、图片或存档；这些内容只存在于用户本机工程。

**角色皮肤与品牌**：`reimu-night` / `reimu-day` / `marisa-night` 三套配色与纹章（三横线 / 鸟居 / 星形）均为本项目原创自绘的 SVG 与色值，不含任何官设立绘、游戏素材或第三方角色图；皮肤名借用东方 Project 角色名仅作致敬性命名，与东方 Project 官方及原作者无任何关联或背书。

## 已知限制

- 真实 Emuera 已做进程级 CliDebug 冒烟与隔离副本自测（`compile/boot/smoke/fuzz`）；尚未在 dsh Web/headless 完整会话里验证 `era_selftest` 后台 job 的 UI 实时推送与审批弹窗。
- `era_selftest` 是 **B 路线**：`--CliDebug` + 隐藏窗口，窗口对象仍在、依赖交互式桌面，不是真无头；`--ewp` 的 `input/click/key` 消息形状尚未摸清。
- `smoke` / `fuzz` 会推进剧情并可能写 sav，必须显式 `allowProgress: true`；默认已在隔离副本里跑，真实游戏目录只建议跑 `compile` / `boot`。
- `CALLSHARP` 插件方法解析是静态启发式：只读 `plugins/` 或 `Plugins/` 顶层带 `PluginManifest` 的 DLL（单个 ≤64 MB、最多 64 个），从元数据字符串推候选方法名，不加载/不执行；注册名不来自类名的插件可能仍报未解析（安全方向）。插件目录扫描在每次构建时重新执行（不进逐文件缓存），替换或新增插件 DLL 后无需 `refresh`。
- `era_reference` 的内建表兜底只覆盖 emuera-lsp 的 core-vm 注册表（331 函数 / 315 语句名），不含 EM+EE 扩展与文档正文。
- 参考数据是**精选快照**（410 条，不是上游全量），且不提供旧 MCP 的 online 兜底：dsh 工具全程离线。
- 公开快照已在 2026-12-13 发布前移除 10 段 Emuera 引擎 C# 实现片段及 1 段源码注释，只保留 ERB 侧可见语义；详见 [`NOTICE-reference.md`](./NOTICE-reference.md)。
- `presentCall` / `presentResult` 没有实现：内置 Web Client 本来也不消费它们，工具走通用行。
- 写盘身份与边界只作用于 `era_*` 工具，不拦原生 `edit` / `write`；权限全开 preset 也不放宽根外硬边界。
- `era_edit_erb` 不做跨进程并发锁：同一文件被两个会话同时改时最后写入者胜（stale-source 守卫只防「读取后被改」；备份与临时文件名已避免碰撞）。
- dsh 的审批 UI **不会出现在工具结果里**：模型看到的只是 `approval: satisfied…`；不要因为工具成功就断言「没有弹审批」。
- CP932 编码器按 Node 的 `shift_jis` 解码器反解建表；极少数重复映射字符取标准区首个码位，`decode→encode` 已用真实文件验证稳定，写回时另有字节级 splice 保底。
- Client 插件 UI 已在 dsh `0.3.0-rc.2` Web 前端（隔离 profile + 无头 Chrome）做端到端走查，包含按钮对比度、Era 工作台五板块、首启五步、343px 窄侧栏横向导航；`plugins.bundle.activation` 启用条在无凭据隔离 Web 环境里未能触发真实启用流程，仅按宿主插槽 props 契约实现并由注册/渲染测试覆盖。
- 皮肤/主题走查（2027-01-01，dsh `0.3.0-rc.2` Web + 无头 Chrome，1440 与 1024 视口）：四套皮肤 × 宿主亮/暗共 10 组界面渲染后对 `.era-ui` 内所有可见文字做实测对比度审计，全部 ≥ 4.5、0 失败、0 控制台错误；另验证了 Era → 标准模式切换后 `data-era-skin` 与 `.era-ui` 节点清零、存储保留、再切回 Era 自动恢复 `reimu-day`。同日代码审查后的修复复验（同一隔离环境）：首启弹窗遮罩在四套皮肤下实测解析为各自 `--era-mask`（host 宿主 token / `rgba(8, 3, 6, 0.62)` / `rgba(36, 26, 30, 0.32)` / `rgba(4, 6, 12, 0.62)`）；工作台五板块（总览 / 上手指南列表与文章 / 专属知识库 / 全局记忆 / 游戏更新）在 host 亮色与三套皮肤下逐页审计，最低 4.72（host 亮色强调徽标）、0 失败（含修复前 `reimu-day` 上手指南列表激活 chip 计数 4.02 的回归点）；皮肤切换器键盘焦点（打开聚焦当前项、↑/↓ 循环、Home/End、Esc 与选中后焦点归还触发按钮、点击外部关闭）与标准模式隔离回归均通过。走查依赖宿主 `app.asar` 解包产物与本机 Chrome，属于手工验收，不在 `npm test` 里。
- 皮肤只做插件内 `data-era-skin` + `.era-ui` 作用域变量，**没有**使用宿主 `useTheme` / `ctx.theme.register` / `overrideTokens`：不改宿主 token、不进宿主设置页（dsh 白名单也不允许第三方注册设置区块），宿主换肤或升级主题 token 时角色皮肤不受影响（`host` 皮肤跟随宿主，需按新 token 重采 fixture 复核对比度）。未做 `marisa-day` 浅色变体；深色皮肤在浅色宿主下不接管宿主外壳（侧栏、输入区仍是宿主配色），只改 Era 工作台/弹窗/起手区等 `.era-ui` 子树。
- 一键更新 v1 不支持 `.zip` 离线包、分页目录树 API 或窗口化合并；GitGud 源只走 `archive.tar.gz` 端点。`/era-update` 命令未实现，Era 工作台「游戏更新」板块改为填入提示词让 AI 调 `era_update_check`。
- 更新器首次在无 baseline 的已有工程上检查时，本地已有且与上游不同的文件会按 `local-created` 冲突列出，需要逐项裁决或用 `resolutions` 解决；先在空目录/临时副本上验收最稳。
- 全局记忆与专属知识库的提示段只在 Era 三 preset 的工具行作用域内注册（`systemPrompt.section`）；provider 的输出、截断与关闭开关由单元测试覆盖，作用域遵循宿主 `ScopedLayers`（与 `era-help` / `era-guide` 的 `/` 菜单实测同一注册上下文）。
- 宿主处于 Developer Preview，接口与 preset 配置仍可能调整；兼容范围以 `engines.dsh`（`>=0.2.0 <0.5.0`）为准。

## 鸣谢

本插件依赖并参考了以下上游项目与内容来源，感谢各位作者的工作：

| 项目 / 仓库 | 作者 | 在本插件中的角色 |
|---|---|---|
| [eraTW 画蛇又添足](https://gitgud.io/era-games-zh/touhou/eratw-sub-modding)（目标游戏本体） | qrchen、Dominare 及上游贡献者 | 领域适配目标：`era_*` 工具、结构告警与更新器围绕其 `develop` 分支 |
| [emuera.sk.doc](https://github.com/qirchen421/emuera.sk.doc) | qrchen 及上游贡献者 | 内置 410 条指令手册快照与部分知识条目（CC BY-NC 4.0） |
| Emuera（原版 / EM+EE / Skia 变体） | MinorShift（原版）、妊\|дﾟ)の中の人 等后续维护者 | 手册与内建名表所描述的引擎本体 |
| [Emuera.EM / EE](https://gitlab.com/EvilMask/emuera.em) | EvilMask、Enter | `CALLSHARP` 插件目录 / `PluginManifest` 语义参照（仅行为重实现，未复制源码） |
| [emuera-lsp](https://github.com/Poboking/emuera-lsp) | Poboking、Yuuki-Okincy | 内建函数 / 语句名表兜底（MIT） |
| [erabasic-analyze](https://github.com/udonko777/erabasic-analyze) | udonko777 | 块嵌套配对告警规则来源（MIT OR Apache-2.0） |
| [mitnc](https://github.com/the-shop/mitnc) | the-shop | 本插件代码许可 MITNC-1.1 的许可文本来源 |
| [DeepSeek Harness（dsh）](https://github.com/deepseek-ai/deepseek-harness) | deepseek-ai | 插件宿主平台与工具契约 |
| ERA_TW 实用向简易代码教程、纸蛇冰沙教程、FES_ 实用进阶、eraTW 目录 FAQ | OwO、纸蛇冰沙、FES_ 等各教程作者 | 引导与教程内容的参考来源（摘要与出处见 [`NOTICE-guide.md`](./NOTICE-guide.md)） |

各上游的仓库地址、锚定 commit、许可与跟进方式统一登记于工作区知识库 `20-上游与引用源清单.md`（非分发内容，不随包发布）。

## 相关项目

- [era-harness](https://github.com/1438998005/era-harness)：同一 eraTW / Emuera 领域的 VS Code 扩展，是本 dsh 插件的同门项目；两者独立分发、无共享运行时代码。
