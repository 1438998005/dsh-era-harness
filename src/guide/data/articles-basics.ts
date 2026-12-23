import type { GuideArticle } from '../types.ts'

const VERIFIED = '对照 src/tools、src/policy.ts 与 0.3.0 界面文案核对于 2026-12-23'

/** 入门与通用（basics）：第一次使用 dsh-era-harness 时的必修课。 */
export const ARTICLES_BASICS: readonly GuideArticle[] = [
  {
    id: 'what-is-era-harness',
    title: '这是什么、能帮你做什么',
    category: 'basics',
    summary: 'dsh-era-harness 是面向 eraTW / Emuera 工程的编辑助手：读懂代码、改得安全、改完能回滚。',
    relatedIds: ['choose-mode', 'first-chat', 'approval-and-boundary'],
    credits: ['old-era-harness'],
    verified: VERIFIED,
    body: `dsh-era-harness（也叫 **Era 编辑模式**）把「编辑 eraTW / Emuera 工程」需要的专用工具交给 DeepSeek Harness 里的 AI 助手。

## 它擅长什么
- **读懂 ERB / ERH**：按文件真实编码读取（CP932 与 UTF-8 混用很常见），不会一打开就乱码。
- **安全地改代码**：先出 dryRun 预览，再备份、写盘，事后可以字节级撤销。
- **帮你定位与诊断**：查符号定义与调用点、诊断日志、对照离线指令手册解释某个指令。
- **解释概念**：用白话讲口上（剧本）与本体（系统脚本）的结构、流程和坑，不直接改文件。

## 它不会替你做什么
- 不会绕过审批静默写盘，也不会修改游戏目录之外的文件（硬边界 \`ERA_OUT_OF_SCOPE\`）。
- 不会自动替你做「一键发布」或上传存档；更新与回滚要你确认。
- 不提供游戏内容本身，引用游戏原文时用占位符代替。

## 三种打开方式
1. 在会话模式选择器里选 **Era 编辑模式 · 本体侧 / 口上侧 / 权限全开**（推荐新手从本体侧或口上侧开始）。
2. 输入框左/右侧会出现 \`Era 工作台\` 小按钮，点开右栏「Era 工作台」随时查指南、知识库、记忆与更新。
3. 直接对 AI 说「先别改文件，带我认识一下这个工程」。

> 不确定从哪开始？点输入区上方的示例句，或看本篇下方的「下一步」。`,
  },
  {
    id: 'choose-mode',
    title: '三个模式怎么选：本体侧 / 口上侧 / 权限全开',
    category: 'basics',
    summary: '三个 Era 模式只差「可写范围 + 是否逐条确认」：改系统脚本选本体侧，写口上选口上侧，批量重构才用权限全开。',
    relatedIds: ['approval-and-boundary', 'kojo-what-and-where', 'set-game-root'],
    credits: ['dsh-source'],
    verified: '对照 cordis.patch.yml 三个 preset 与 0.3.0 模式选择器文案核对于 2026-12-23',
    body: `三个 Era 模式在模式选择器里分别显示为：

| 模式 | 适合谁 | 可直接改哪里 | 写盘确认 |
|---|---|---|---|
| **Era 编辑模式 · 本体侧** | 改系统脚本、CSV、配置 | 工程根内、口上目录 **以外** 的 ERB / ERH / CSV / 配置 | 每次真实写盘都会询问 |
| **Era 编辑模式 · 口上侧** | 写口上、EVENT_MESSAGE、KOJO 文件 | 口上目录内的口上相关文件 | 每次真实写盘都会询问 |
| **Era 编辑模式 · 权限全开** | 大范围重构、跨两侧改名 | 工程根内任意文件 | 不逐条确认（仍会先备份） |

## 不是「人格」，而是「可写范围」
「本体侧 / 口上侧」只约束 AI 能直接写哪些文件，不改变它的说话方式。跨到另一侧写文件时，会转成一次人工确认；超出工程根则直接拒绝。

## 怎么选
- **第一次用**：选「本体侧」或「口上侧」，跟着你的任务走；有确认在，改错了也能撤销。
- **改完系统设置要顺手调口上**：不用换模式，跨侧写入会在确认框里让你点头。
- **权限全开**：只建议在你信任当前任务、且已经看过 dryRun 预览时用；它不会跳过备份与工程根边界。

## 换模式会怎样
在空白会话（还没发第一句）里切换模式是立刻生效的：顶部的模式名称会变，指南按钮与引导提示也会跟着出现或隐藏。**非 Era 模式下本插件不显示任何界面、不注册任何工具**，所以平时用标准模式完全不受影响。`,
  },
  {
    id: 'set-game-root',
    title: '告诉插件你的游戏在哪：gameRoot 与工作区',
    category: 'basics',
    summary: 'gameRoot 是工程根路径：在插件页对应 Era 工具行的配置里填写；留空时会按会话工作区或规则回退。',
    relatedIds: ['approval-and-boundary', 'install-three-steps', 'project-structure'],
    verified: '对照 src/config.ts、src/policy.ts 与 dsh 插件配置表单行为核对于 2026-12-23',
    body: `插件要读写 ERB，必须先知道 **eraTW 工程根目录**（也就是包含 \`ERB/\`、\`CSV/\`、\`SAV/\` 的那一层）。

## gameRoot 在哪填
1. 打开左侧 **插件** 页，找到 \`dsh-era-harness\`（Era 编辑模式）。
2. 打开详情/配置，里面有三套 Era 预设各自的 **era-tools** 工具行；把 \`gameRoot\` 填成你的工程根绝对路径。
3. 保存后新开会话生效；如果只改某一个模式，记得三处分别检查。

## 留空会怎样
- 工具会优先尝试从当前会话的工作区推断工程目录；推不出来时会报错并提示你配置。
- 想确认当前生效的根路径，可以直接问 AI：**「先别改文件，告诉我你现在认为工程根是哪里、依据是什么」**，或让它调用 \`era_identity\` 检查某个路径。

## 选哪个路径
- 填 **工程根**（能看到 \`ERB\` 文件夹的那层），不是 \`ERB\` 子目录本身，也不是游戏 exe 所在目录的上一层。
- 路径含空格或中文没问题，填完整绝对路径即可。
- 只读参考目录、别的工程不要填进来——工程根之外的路径会被硬边界拒绝。

## 工作区与 gameRoot 的区别
- **会话工作区**：DeepSeek Harness 用来组织文件读写与上下文的目录，在输入框上方的「工作区」选择器里切换。
- **gameRoot**：本插件专用的工程根。两者最好指向同一个工程；如果你把工作区选在了工程里，哪怕 gameRoot 暂未填，也有机会自动推断。

> 权限全开也只放宽到 **gameRoot 之内**；它不等于可以写任意磁盘路径。`,
  },
  {
    id: 'approval-and-boundary',
    title: '审批与边界：什么时候会问你、什么时候直接拒绝',
    category: 'basics',
    summary: '真实写盘与启动引擎/自测会请求确认；跨身份写入转人工确认；工程根之外直接拒绝 ERA_OUT_OF_SCOPE。',
    relatedIds: ['backup-and-undo', 'choose-mode', 'engine-start-selftest'],
    verified: '对照 src/policy.ts（evaluateWriteGate / evaluateGameGate / evaluateEraScope）核对于 2026-12-23',
    body: `dsh-era-harness 有两道闸：**要不要问你**（审批）与 **允不允许做**（边界）。

## 会弹确认的操作
- **真实写盘 / 撤销**（\`era_edit_erb\` 非 dryRun、\`era_undo_edit\`）：在本体侧或口上侧下，写盘前会请你确认；权限全开下不逐条询问。
- **跨身份写入**：本体侧会话要改口上目录（或反过来），即使开了自动批准也会转人工确认。
- **启动真实引擎 / 自测**（\`era_game_start\`、\`era_selftest\`）：启动前会说明可能的副作用（例如写存档、\`lazyloading.bin\`、日志与缓存）。
- **dryRun 预览不问你**：它只读不写，适合先看会发生什么。

## 直接拒绝的情况
- 路径解析后落在 **gameRoot 之外**：返回 \`ERA_OUT_OF_SCOPE\`，无论什么模式都一样；请把任务限制在工程根内。
- 你拒绝了审批：操作不执行，草稿状态保留，可以改完再试。

## 确认时看什么
确认卡片会带上操作摘要（文件、行区间、原因）。点确认前扫一眼「文件对不对、位置对不对」；不放心就先点取消，让 AI 出 dryRun 或解释。

## 和宿主审批的关系
- 宿主自己也有工具审批/自动审查策略（例如 auto-review）；本插件只负责自己工具的写前确认，不会替宿主改策略。
- 你在确认框里看到的「允许一次 / 拒绝」属于本插件的写前闸；权限全开只是去掉逐条确认，不会跳过硬边界与备份。`,
  },
  {
    id: 'first-chat',
    title: '第一句话怎么开口：目标 + 文件 + 约束 + 期望结果',
    category: 'basics',
    summary: '好提示词四要素：要做什么、涉及哪个文件/目录、什么不能碰、希望拿到什么结果；不确定时先说「先别改文件」。',
    relatedIds: ['what-is-era-harness', 'choose-mode', 'approval-and-boundary'],
    verified: '对照 dsh 0.3.0 输入区与现有工具契约核对于 2026-12-23',
    body: `AI 不需要你懂 ERB 术语，但需要你讲清四件事：

1. **目标**：要改什么 / 要查什么（例：给某个角色加一句口上、让报错消失）。
2. **文件或目录**：尽量贴路径或说目录名；不知道路径就说「帮我先找到」。
3. **约束**：不能动的范围、要不要保留原缩进、先别写盘等。
4. **期望结果**：解释清楚就行？给出 diff？还是写完并验证？

## 好例子
- 「先别改文件。我选了本体侧，帮我认识这个工程：只读，告诉我 \`ERB\` 目录的组织方式，以及改系统脚本该从哪看起。」
- 「我想在口上目录加一段剧情触发文本。先给我结构步骤和要改的文件，我确认后你再写；不要用通用编辑器硬改。」
- 「\`Emuera.log\` 里有这条报错（贴出来）：帮我判断是哪个文件/函数，下一步查什么。」

## 不太好的例子
- 「帮我改一下」（没说哪里、改什么、能不能写盘）。
- 「把整个游戏全改好」（范围太大，容易跨边界或破坏约定）。

## 为什么常说「先别改文件」
- 先拿到解释与方案，再决定改不改，比改完发现方向不对省事。
- 本插件的写盘本来就带确认与备份，但先看 dryRun 摘要仍然是最稳的习惯。
- 如果你想让 AI 直接动手，也可以明说「确认好之后直接 dryRun → 写盘」，它会按审批流程走。

> 小技巧：输入 \`/\` 能看到可用指令与技能；输入 \`@\` 引用文件。「Era 工作台」里每篇文章都有 **我还是听不懂，请详细解释** 按钮，点一下会把白话讲解请求填进草稿。`,
  },
  {
    id: 'backup-and-undo',
    title: '改坏了怎么办：dryRun、备份与撤销',
    category: 'basics',
    summary: '写前先 dryRun，真写会先备份；用 era_list_backups 看快照、era_undo_edit 做字节级撤销。',
    relatedIds: ['edit-workflow', 'approval-and-boundary'],
    verified: '对照 src/tools/edit.ts、src/tools/undo.ts 与 src/domain/write-erb.ts 核对于 2026-12-23',
    body: `本插件把「改坏可恢复」当成硬约定：**没有备份路径就不落盘**。

## 标准三步
1. **preview（dryRun）**：\`era_edit_erb\` 传入 \`dryRun: true\`，只返回将要改的文件、行区间与 diff 摘要，不写文件。
2. **写盘**：确认无误后再不带 dryRun 调一次；写盘前会自动保存一份原文件备份，并按配置请求你确认。
3. **需要时撤销**：\`era_undo_edit\` 按备份做字节级还原，恢复后文件内容与改前一致。

## 查看备份
- 问 AI「列出这个工程的备份」→ 它会调 \`era_list_backups\`，告诉你备份 id、时间、对应文件。
- 备份目录由插件配置 \`baselineDir\` 控制；没配置时用默认位置（在工程或插件数据目录内，AI 会报出实际路径）。
- **更新器的备份**是另一套：位于工程根 \`_备份/update_backup_<日期>_<时间>_.../\`，用 \`era_update_rollback\` 回滚，不要和单文件备份混用。

## 常见问题
- **改了没生效？** 先看游戏是否需要重新加载（\`lazyloading.bin\` 缓存），再检查是不是改在了另一份副本里。
- **撤销会不会覆盖我后来的修改？** 会——撤销按备份恢复整份文件。如果你在两次修改之间手改过同一文件，先和 AI 确认备份 id。
- **更新和单文件编辑同时做了怎么办？** 先回滚更新（它有自己的备份），再用 \`era_undo_edit\` 处理单文件改动，顺序不要反。`,
  },
  {
    id: 'read-logs',
    title: '看日志：Emuera.log、Analysis.log 与 CliDebug JSONL',
    category: 'basics',
    summary: '日志是诊断事实来源：Emuera.log 看运行报错，Analysis.log 看分析结果，CliDebug JSONL 看引擎事件流。',
    relatedIds: ['edit-workflow', 'engine-start-selftest', 'cli-debug'],
    verified: '对照 src/tools/log.ts、src/domain/log 与 src/domain/engine/clidebug.ts 核对于 2026-12-23',
    body: `没有日志时，AI 的结论只能算**静态推断**；有日志时才能说「事实指向这里」。

## 三种日志
- **\`Emuera.log\`**：引擎运行时写出的错误与警告，最常见的是 ERB 语法错、未定义变量/函数、行号定位。让它诊断时报错文本或文件路径，AI 会用 \`era_log_diagnose\` 归类。
- **\`Analysis.log\`**：引擎启动或分析阶段输出的统计/诊断信息，用于判断加载了哪些脚本、有没有被动跳过。
- **CliDebug JSONL**：通过 \`era_game_start\` 以调试模式启动引擎后产生的结构化事件流（每行一条 JSON），适合跟踪执行到了哪一步、卡在哪个函数。

## era_log_diagnose 做什么
- 读取日志文件（只读）、识别报错模式、给出涉及的文件/行号与可能原因；
- 日志太大时只取有界片段，不会把整份日志塞进上下文；
- 找不到日志时会明确说「未找到」，而不是编造内容。

## 使用建议
- 先贴报错原文（或告诉 AI 日志路径），再说你刚才做了什么操作（点了哪个菜单、读了哪个存档）。
- 如果日志里是乱码，很可能是编码不对：让 AI 用 \`era_read_erb\` 或专门的日志读取方式确认编码，不要自己用记事本另存为 UTF-8。
- 改完代码要验证时，重启引擎再复现一次，让新日志覆盖旧结论。`,
  },
  {
    id: 'engine-start-selftest',
    title: '启动引擎与自测：era_game_start / era_game_control / era_selftest',
    category: 'basics',
    summary: '这三个工具会启动真实 Emuera 进程或自动化冒烟，可能写存档与缓存；适合改完验证，不适合随便点。',
    relatedIds: ['read-logs', 'approval-and-boundary', 'kojo-verify'],
    verified: '对照 src/tools/game.ts、src/tools/selftest.ts 与 src/policy.ts 核对于 2026-12-23',
    body: `这三个工具作用于**真实引擎**，启动前会请求确认并说明副作用。

## 各自做什么
- **\`era_game_start\`**：在 gameRoot 下启动 Emuera（或指定的引擎可执行文件），可选 CliDebug 调试通道；返回会话 id 与启动状态。
- **\`era_game_control\`**：控制已启动的调试会话：发送只读命令、查询状态、干净退出等。
- **\`era_selftest\`**：无头自测——用隔离/临时环境跑 smoke / fuzz 等检查（例如把流程推进若干步），输出结构化结果；用于改完 ERB 后的快速回归。

## 可能的副作用（确认前请知悉）
- 引擎启动可能按自身行为写入 \`sav/\` 存档、\`lazyloading.bin\`、日志与缓存文件；
- 自测若推进剧情，可能改变存档或临时数据（工具会尽量用隔离目录，但不保证完全不碰工程内文件）；
- 自测/调试会话结束时应让 AI 正常收尾（\`era_game_control\` 退出），避免残留进程占用文件。

## 什么时候用
- 改完一段 ERB、想确认「还能不能启动、有没有语法错」时。
- 需要真实事件流来定位「为什么这段口上没触发」时（用 CliDebug JSONL）。
- 只是改注释或小文本时不一定要启动；先问 AI「这步是否必须跑引擎」。`,
  },
  {
    id: 'install-three-steps',
    title: '安装与启用：三步进入 Era 模式',
    category: 'basics',
    summary: '插件页确认启用 → 配置游戏目录 → 新会话选 Era 模式；非 Era 模式不显示任何界面。',
    relatedIds: ['choose-mode', 'set-game-root', 'faq-explain-more'],
    verified: '对照 0.3.0 插件页/模式选择器与 dsh 插件安装流程核对于 2026-12-23',
    body: `## 第一步：确认插件已启用
1. 打开左侧 **插件** 页。
2. 在已安装列表里找到 \`dsh-era-harness\`（显示名与描述见插件详情）。
3. 确认它处于启用状态；如果是首次安装，启用后会出现一条简短的使用引导（详情页里也有「怎么用」区块）。

## 第二步：填好配置
- 打开本插件详情/配置，为三套 Era 预设的 **era-tools** 行填 \`gameRoot\`（你的 eraTW 工程根绝对路径）。
- 其它开关（\`requireWriteApproval\`、\`identity\`、\`personaRoots\` 等）通常保持默认即可；详见「告诉插件你的游戏在哪」。

## 第三步：新开会话并选模式
- 点 **新会话**，在输入区上方的模式选择器里选 **Era 编辑模式 · 本体侧 / 口上侧 / 权限全开**。
- 第一次在某台电脑上选中 Era 模式时，会弹出五步新手引导；跟着看完或点「以后再说」即可（本机只自动弹一次，之后可在输入区上方点「重新打开新手引导」）。
- 输入区会出现 \`指南\` 按钮；输入 \`/\` 可找到 \`/era-help\` 或 \`era-guide\` 技能。

> 升级或重装插件后，如果插件页显示未启用，回到第一步确认即可；你的工程文件和已有备份不受影响。`,
  },
]