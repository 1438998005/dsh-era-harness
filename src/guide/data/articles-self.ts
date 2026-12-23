import type { GuideArticle } from '../types.ts'

const VERIFIED = '对照 src/tools、src/domain 与内嵌知识条目核对于 2026-12-23'

/** 本体线（self）：改系统脚本、查结构、理解流程与升级的人需要的知识。 */
export const ARTICLES_SELF: readonly GuideArticle[] = [
  {
    id: 'project-structure',
    title: 'eraTW 工程长什么样：ERB / ERH / CSV / SAV 与目录分工',
    category: 'self',
    summary: '工程根下 ERB 放脚本、ERH 放头文件、CSV 放数据表、SAV 存存档；先认清目录再动手，别把文件放错层。',
    relatedIds: ['erabasic-basics', 'structure-and-knowledge', 'set-game-root'],
    credits: ['old-era-harness', 'ingame-faq'],
    verified: '对照内嵌知识 project-structure-discipline 与游戏目录只读结构核对于 2026-12-23',
    body: `不同 eraTW 整合包会有自己的子目录习惯，但顶层分工大体一致（**具体以现场工程为准**）：

- **\`ERB/\`**：可执行脚本（\`.ERB\`）与头文件（\`.ERH\`）。系统流程、角色数据装载、口上、事件都在这里。
- **\`CSV/\`**：表格数据（角色、性格、道具、参数等），由引擎加载，格式与列顺序有约定。
- **\`SAV/\`**：玩家存档；不是源码，不要随手改/删。
- **\`resources/\`（或图片/音频目录）**：素材资源。
- **\`ERB/DIM.ERH\` 或类似声明文件**：全局变量、常量、版本号等集中声明处。

## 三层常见的分工
1. **引擎层 / 公共流程**：主循环、指令分发、存档迁移、渲染（本体侧的系统脚本）。
2. **数据层**：CSV + 读取/解析代码，把静态表变成运行时变量。
3. **表现层**：口上、事件文本、按钮与提示（口上侧居多）。

## 为什么「放错层」很危险
- 把口上代码塞进系统脚本目录：身份判定与后续更新合并都容易出问题。
- 在 \`ERB\` 外乱放 \`.ERB\` 文件：引擎根本不会加载。
- 直接改 \`CSV\` 的列顺序：所有按列号读取的代码都会错位。

## 安全做法
- 让 AI 先只读盘点：「列出 ERB 顶层结构、找到主循环入口与变量声明文件，先别改」。
- 改动前先确认目标文件属于哪个层；不确定就调 \`era_identity(path)\`。`,
  },
  {
    id: 'erabasic-basics',
    title: 'ERABASIC 入门：变量、语句、函数与 # 指令',
    category: 'self',
    summary: 'ERABASIC 是用文本写的脚本语言：@函数、#声明、$标签、变量与 IF/PRINT 语句；遇到不确定的语法先查 era_reference。',
    relatedIds: ['project-structure', 'symbols-and-refs'],
    credits: ['emuera-sk-doc', 'owo-tutorial'],
    verified: '对照内嵌知识 erabasic-syntax-directives 与 reference 快照核对于 2026-12-23',
    body: `## 基本构成
- **函数 / 标签**：以 \`@\` 开头的函数声明，以 \`$\` 开头的标签；可以被 \`CALL\` / \`JUMP\` / \`GOTO\` 引用。
- **声明**：以 \`#\` 开头的预处理器指令，例如 \`#DIM\`（局部变量）、\`#DIM\` / \`#GLOBAL\` 等；\`#LOCALSIZE\` 这类指令控制容量。**声明写错，运行时就可能报未定义或容量不足。**
- **语句**：赋值、\`IF\` 分支、\`SELECTCASE\`、\`PRINT\` 族、\`RETURN\` 等；每行通常一条语句。
- **注释**：以 \`;\` 开头的行是注释（具体以引擎为准）。

## 怎么查语法
- 对某个指令不确定时，让 AI 调 **\`era_reference(name)\`**（按名字精确查）或 **\`era_search_reference(query)\`**（按关键词搜）。离线快照包含 404 条条目 / 725 个可检索名字。
- 指令名必须大写或按手册写法；带上 \`#\` 的声明类指令在手册里有单独条目。
- 看手册时留意「引入引擎」标记：老引擎不支持的指令不要用。

## 常见的新手误区
- **把注释当成可执行分支**、或把文本行当成代码；改之前看这一行是否以 \`;\` 开头。
- **漏写 \`#ENDIF\` / \`ENDIF\`** 等配对收尾；本插件的结构告警会提醒但不会替你全量编译。
- **变量名随手起**：系统里全局变量可能和已有声明冲突，新增前先搜一遍。
- **只改 \`#DIM\` 的数量却没检查所有引用点**：用 \`era_symbols\` 查引用。`,
  },
  {
    id: 'edit-workflow',
    title: '改本体代码的标准流程：读日志 → 诊断 → 定位 → dryRun → 写 → 验证',
    category: 'self',
    summary: '先读再写、先预览再落盘、改完要验证；任何一步不确定就停下来问，别靠猜。',
    relatedIds: ['backup-and-undo', 'symbols-and-refs', 'read-logs', 'engine-start-selftest'],
    verified: '对照三个 preset 的 persona 提示词与现有 15 个工具契约核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `这是本插件内置的默认工作流，也是推荐你和 AI 协作的方式：

1. **读日志**：有报错先看 \`Emuera.log\` / \`Analysis.log\`，让 AI 调 \`era_log_diagnose\`；没有日志就明说「结论只是静态推断」。
2. **诊断**：确认涉及的文件/函数/阶段；必要时用 \`era_read_erb\` 读相关函数上下文。
3. **定位**：用 **\`era_symbols\`** 查函数或标签的定义（defs）与调用点（refs）——它认得 \`CALL\` / \`JUMP\` / \`GOTO\` 并会跳过文本与跳过段。
4. **dryRun 预览**：让 AI 调 \`era_edit_erb(dryRun: true)\`，只输出将改的文件、行区间与 diff 摘要。
5. **写盘**：确认无误后再真写；本体侧/口上侧会弹确认，权限全开仍会自动备份。
6. **验证**：结构告警无新增 → 需要时 \`era_selftest\` / 启动引擎复现；失败就 \`era_undo_edit\` 回到改前，再查原因。

## 让 AI 这样配合你
- 「先读后写，改之前把行号和 diff 给我看。」
- 「一次只改一个函数，不要顺手格式化无关行。」
- 「保持原文件的缩进和编码；别动其它文件。」

## 关于「最小改动」
不是一句口号：改动范围越小，回滚越容易、diff 越可读、与上游更新合并时冲突越少。`,
  },
  {
    id: 'symbols-and-refs',
    title: '找得到、改不坏：era_symbols 的定义与调用点',
    category: 'self',
    summary: 'era_symbols 查函数/标签的定义与引用；改名前先看 refs，确认所有调用点都在掌控中。',
    relatedIds: ['edit-workflow', 'erabasic-basics', 'project-structure'],
    verified: '对照 src/tools/symbols.ts、src/domain/symbols 与测试核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `## 它能查什么
- **defs**：某符号（函数名或标签名）在哪些文件、哪些行定义。
- **refs**：哪些地方通过 \`CALL\` / \`JUMP\` / \`GOTO\` 等引用了它；文本里的同名文字会被过滤掉。
- 输出会带上文件名与行号，方便再用 \`era_read_erb\` 精读上下文。

## 为什么不用全文搜索
- 名字可能出现在台词、注释、\`[SKIPSTART]\` 跳过段里：全文搜索会报出一堆假引用。
- 象 \`CALLFORM\`（按名字动态调用）或字符串拼出来的调用，搜索看不出来——这时要结合流程推断并保守改名。

## 改名前检查清单
1. 让 AI 先 \`era_symbols\` 看 \`defs\`：确认只有一处定义，还是多处同名。
2. 看 \`refs\`：所有调用点是否都打算改？有没有出现在别的角色/事件里？
3. 如果是 **标签**：确认它没有被字符串或动态调用；必要时保留旧名做兼容入口。
4. 改完后再查一次 \`refs\` 与结构告警，确认没有断链。

## 典型用法
- 「这个函数是谁在调用？先查 refs，不要改。」
- 「我准备把 \`@FOO\` 改名为 \`@FOO2\`，列出所有需要一起改的位置。」`,
  },
  {
    id: 'structure-and-knowledge',
    title: '内嵌知识怎么用：8 条白话卡与 era_knowledge',
    category: 'self',
    summary: '插件内置 8 条 eraTW 结构知识（编码、流程、口上契约、更新闸门等）；用 era_knowledge 读原文、用白话卡快速理解。',
    relatedIds: ['project-structure', 'kojo-what-and-where', 'version-update-notes'],
    verified: '对照 src/domain/knowledge/data/index.ts 的 8 个条目与 src/tools/knowledge.ts 核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `## 8 条内嵌知识（id 与主题）
| id | 主题 |
|---|---|
| \`interpreter-encoding-discipline\` | 解释器编码纪律（Emuera 文件读写） |
| \`update-merge-gates\` | 导入/合并总闸门（G1–G8） |
| \`kojo-structure-contracts\` | 口上结构契约（K 编号 / M_KOJO 命名 / 分发） |
| \`project-structure-discipline\` | 工程结构纪律（三层架构 / 变量槽位 / 缓存版本） |
| \`main-flow-pipeline\` | 主流程与指令生命周期（\`DOTRAIN 999\` / \`SOURCE_CHECK\` / \`TURN_RESET\`） |
| \`obj-qol-conventions\` | OBJ 数据框架与 qol 层约定 |
| \`version-up-and-save-migration\` | 版本升级与存档迁移 |
| \`erabasic-syntax-directives\` | EraBasic 函数头指令与局部变量元素数 |

（完整 id 以 \`era_knowledge\` 返回的目录为准；上表的名称只作导航。）

## 两个工具
- **\`era_knowledge\`**：按 id 读取某条知识的完整内容；不传 id 时列出目录。
- **\`era_search_knowledge\`**：按关键词搜多条知识并返回片段。

## 「白话卡」是什么
Era 工作台的「上手指南 → 知识白话」对每条给三句话：一句话解释、为什么重要、什么时候该问 AI。它不是知识原文的替代，读完白话仍建议让 AI 调 \`era_knowledge\` 看契约细节。

## 什么时候用
- 改口上前：看 \`kojo-structure-contracts\` 与 \`encoding-discipline\`。
- 做更新/合并前：看 \`update-merge-gates\` 与 \`version-up-and-save-migration\`。
- 查主流程调度顺序：看 \`main-flow-pipeline\`。`,
  },
  {
    id: 'version-update-notes',
    title: '版本升级与更新合并：闸门、备份与冲突处理',
    category: 'self',
    summary: 'eraTW 更新会和你本地改动打架：更新前先检查闸门，冲突时不要硬覆盖；先用 dryRun/计划看清差异，再决定保留哪一边。',
    relatedIds: ['update-eratw', 'structure-and-knowledge', 'backup-and-undo'],
    verified: '对照内嵌知识 update-merge-gates、version-up-and-save-migration 与更新功能设计核对于 2026-12-23',
    credits: ['old-era-harness'],
    body: `## 为什么升级不能直接覆盖
- 你改过的 ERB 文件与上游新版本同名时，直接覆盖会丢掉你的本地改动。
- 引擎/存档格式升级可能涉及 \`SAV\` 迁移与变量声明变化，跨版本乱合并会让存档读不进去。
- 口上、CSV、系统脚本之间的约定（见「内嵌知识」的契约条目）也可能随版本调整。

## 本插件的处理原则
- **先看后动**：更新工具先检查上游、生成更新计划与冲突列表；没有确认前不写盘。
- **备份优先**：真正应用更新前会把受影响文件复制进 \`_备份/update_backup_<时间>_...\` 并记录清单，可一键回滚。
- **冲突交给人**：冲突文件不自动覆盖；AI 会把两边的改动点列出来（dryRun/差异摘要），由你决定保留哪边或让 AI 逐个处理。
- **分步验证**：应用后先启动引擎/自测，确认能进游戏主界面与存档读取正常。

## 常见坑
- 更新后中文变乱码：多为合并时编码被改；回滚后用 \`era_read_erb\` 按原编码处理。
- 更新后改了没生效：可能读的是 \`lazyloading.bin\` 缓存；重启引擎或按工具提示清理。
- 存档读不出：先不要继续写盘，回滚更新并查 \`version-up-and-save-migration\` 的迁移时机。
- 把「单文件撤销」和「更新回滚」混用：先回滚更新，再用 \`era_undo_edit\` 处理单文件改动。`,
  },
]