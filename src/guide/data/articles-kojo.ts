import type { GuideArticle } from '../types.ts'

const VERIFIED = '对照 src/domain/identity.ts、src/domain/structure.ts、内嵌知识 kojo-structure-contracts 与 0.3.0 界面核对于 2026-12-23'

/** 口上线（kojo）：写口上（剧本）的人需要的结构与工具。 */
export const ARTICLES_KOJO: readonly GuideArticle[] = [
  {
    id: 'kojo-what-and-where',
    title: '口上是什么、放在哪、和本体有什么区别',
    category: 'kojo',
    summary: '口上是角色台词与事件文本（KOJO / EVENT_MESSAGE 等）；通常在口上目录里，属于「口上侧」，与系统脚本（本体侧）分治。',
    relatedIds: ['kojo-minimal-template', 'choose-mode', 'structure-and-knowledge'],
    credits: ['paper-snake', 'owo-tutorial', 'ingame-faq'],
    verified: VERIFIED,
    body: `## 口上是什么
**口上（KOJO）** 指角色在不同条件下说出的台词、旁白与事件文本。它决定「什么时候、对谁、说什么」，而不是游戏系统怎么算数值。\n- 常见文件形态：\`KOJO_*.ERB\`、\`EVENT_MESSAGE*.ERB\`、\`CHARA_KOJO*.ERB\`，以及口上目录里按角色/编号拆分的 ERB。\n- 也有口上以函数形式挂在某个角色、事件或指令下，由主流程在合适时机调用。

## 放在哪
- 典型布局：工程根下的 **口上目录**（目录名常含「口上」「kojo」）或 \`ERB\` 内的口上相关文件。
- 位置不是唯一判据：本插件判断「是否属于口上侧」时会综合目录名、文件名（\`KOJO\` / \`EVENT_MESSAGE\` / \`CHARA_KOJO\` 前缀）与路径；拿不准就问 AI「\`era_identity(路径)\` 看一下」。

## 与本体侧的区别
| | 口上侧 | 本体侧 |
|---|---|---|
| 关心的事 | 触发时机、台词分支、事件文本 | 系统流程、变量、CSV 配置、渲染与存档 |
| 改动影响 | 某个角色/事件的文本表现 | 全游戏规则与稳定性 |
| 常用工具 | \`era_read_erb\`、\`era_reference\`、\`era_selftest\` | \`era_symbols\`、\`era_log_diagnose\`、\`era_profile\` |

## 写口上的安全习惯
- 一次只改一个角色的一段；改完让 AI 跑结构告警或自测，确认没有破坏契约。
- 不复制别人的口上原文；参考结构可以，内容自己写。
- 不确定触发点有没有被别处调用：先让 AI 用 \`era_symbols\` 查这个标签/函数的 \`refs\`。`,
  },
  {
    id: 'kojo-minimal-template',
    title: '一条口上的最小构成：触发标签 + 条件 + 输出',
    category: 'kojo',
    summary: '先想清楚「谁在什么时候触发它」，再写条件判断和文本输出；这里只讲结构，不提供可抄的模板代码。',
    relatedIds: ['kojo-text-output', 'kojo-branch-and-events', 'kojo-common-pitfalls'],
    credits: ['paper-snake', 'owo-tutorial'],
    verified: '只作结构说明，未引用模板内容；指令名已对照 reference 快照核对于 2026-12-23',
    body: `一条最小口上，本质上是三件事（**这里用伪代码讲思路，不是模板**）：

\`\`\`text
【触发入口】某个会被引擎/主流程调用的函数或标签（例如 EVENT 系、角色互动入口）
    ↓ 判断条件：现在该说这段台词吗？
【条件分支】用 IF / ELSEIF / SELECTCASE 判断角色、好感、时间、事件阶段……
    ↓ 满足时才继续
【文本输出】用 PRINT / PRINTFORML 等把台词或旁白输出到画面
\`\`\`

## 1. 触发入口
- 先问：这段台词应该在什么时机出现？是每次交互都可能出现，还是某个事件专用？
- 入口名字最好遵循工程已有命名习惯，并避开引擎保留名；让 AI 用 \`era_symbols\` 看同类口上怎么命名。

## 2. 条件判断
- 最简单的条件是「对某个角色生效」；复杂些会叠加时间、地点、事件阶段、数值阈值。
- 条件尽量不要写死一堆魔法数字：让 AI 帮你对照工程里的常量或已有写法。

## 3. 文本输出
- 台词可以由 \`CALLNAME\` 带出角色名；输出指令与颜色控制见「输出指令：PRINT 家族怎么选」。
- 文本里的变量引用、换行和全角标点要跟文件编码一致；中文与日文文本混排时尤其注意。

## 下一步
- 让 AI 「先别改文件」：给它角色名和你想要的场景，让它先给出「入口 + 条件 + 输出」的提纲。
- 确认提纲后再让它写，并先看 dryRun 预览。`,
  },
  {
    id: 'kojo-text-output',
    title: '输出指令：PRINT 家族、CALLNAME 与颜色',
    category: 'kojo',
    summary: 'PRINT/PRINTL 直接输出，PRINTFORM 家族支持字符串表达式与变量插值；CALLNAME 输出角色名；SETCOLOR 改颜色。',
    relatedIds: ['kojo-minimal-template', 'kojo-branch-and-events', 'erabasic-basics'],
    verified: '指令名与用途对照 emuera.sk.doc 离线快照（CC BY-NC 4.0）核对于 2026-12-23',
    credits: ['emuera-sk-doc', 'owo-tutorial'],
    body: `下面只列写口上最常用的几组；每个指令的完整参数请让 AI 调 \`era_reference(name)\` 查离线手册。

## 普通输出
- **\`PRINT\`**：输出普通文本，不换行。
- **\`PRINTL\`**：输出并换行。
- **\`PRINTW\`** 等变体按需使用；不确定区别时查手册，不要凭印象混用。

## 带表达式 / 变量的输出
- **\`PRINTFORM\` / \`PRINTFORML\`**：输出字符串中可嵌入变量或表达式，用 \`%...%\` 形式插值；用于「说出台词时顺带显示数值/名字」。
- \`PRINTFORMS\` 系列是字符串专用的变体（不解析数字表达式），纯文本/字符串拼接时更安全。
- **\`CALLNAME\`**：输出当前对象（例如被攻略角色）的名字，常用于「某某说：……」里的名字部分。

## 颜色与样式
- **\`SETCOLOR\`**：按颜色码切换文本/背景色；**\`SETCOLORBYNAME\`** 可按颜色名设置。
- **\`RESETCOLOR\`**：恢复默认颜色。**改完颜色记得在台词结束时复位**，否则后面所有输出都会染色——这是口上最常见的副作用。

## 写文本时的注意
- 换行与缩进按文件原有风格；不要为了排版顺手把全角空格改成半角。
- 文本里的 \`\` 或类似符号在 ERB 中可能有特殊含义，输出普通符号前先确认是否需要转义。
- 大段台词一次最多让 AI 改一段，便于用 dryRun 核对。`,
  },
  {
    id: 'kojo-branch-and-events',
    title: '条件分歧与事件结构：IF / SELECTCASE 的用法',
    category: 'kojo',
    summary: 'IF 管真假分支，SELECTCASE 管多值分支；事件里先判断「是否已触发 / 条件是否满足」，再决定走哪条文本。',
    relatedIds: ['kojo-minimal-template', 'kojo-text-output', 'kojo-verify'],
    verified: '指令名对照 reference 快照，结构说明为原创摘录，未复制教程原文（2026-12-23）',
    credits: ['paper-snake', 'owo-tutorial'],
    body: `## 选择哪个分歧指令
- **\`IF\` / \`ELSEIF\` / \`ELSE\` / \`ENDIF\`**：条件只有「成立 / 不成立」或少数几种组合时用；每一层 \`IF\` 都要有配对的 \`ENDIF\`。
- **\`SELECTCASE\` / \`CASE\` / \`CASEELSE\` / \`ENDSELECT\`**：同一个值要分很多种情况（例如不同角色、不同时间段、不同阶段）时用；比一长串 ELSEIF 更好读。
- 条件里的比较运算、逻辑与字符串比较写法以手册为准；不确定时用 \`era_search_reference\` 查。

## 事件函数的常见骨架
1. **是否已经发生过**：先判断事件标记/计数值，已经走过就跳过，避免重复触发。
2. **条件是否满足**：时间、地点、角色状态、数值阈值等；不满足就让流程正常返回。
3. **文本分支**：按阶段/角色走 \`SELECTCASE\`，每个分支只输出该分支的台词。
4. **收尾**：更新标记或计数（如果需要），让后续流程能接着走。

## 嵌套与可读性
- 分支嵌套不超过两三层；超了就拆成辅助函数/标签，用 \`CALL\` 进来。
- 条件变量建议起有意义的英文/拼音名，避免 a1、b2 这种看完不知道代表什么的名字。
- 分支里不要混入大段与文本无关的系统改动；口上文件尽量只做「判断 + 输出」。

## 不确定某处怎么改？
把上下文（函数名 + 你想要的场景）告诉 AI，让它先用 \`era_read_erb\` 读原函数，再给出分支方案；确认前不要让它写盘。`,
  },
  {
    id: 'kojo-common-pitfalls',
    title: '写口上最常见的坑：编码、全角半角、缩进与跳过段',
    category: 'kojo',
    summary: '编码别用通用编辑器硬改；全角/半角与缩进保持原样；[SKIPSTART] 段不会执行；高频指令优先。',
    relatedIds: ['kojo-what-and-where', 'kojo-verify', 'read-logs'],
    verified: '对照内嵌知识 encoding-discipline、src/domain/encoding.ts 与游戏目录只读观察核对于 2026-12-23',
    credits: ['ingame-faq', 'owo-tutorial'],
    body: `## 1. 编码：最常见也最致命
- ERB 文件常见 **CP932（Shift-JIS）** 与 **UTF-8（带或不带 BOM）**混用；同一目录里不同文件编码也可能不同。
- **不要用通用编辑器的“另存为 UTF-8”去修乱码**：会让整个文件在某处开始乱码或直接加载失败。
- 正确做法：让 AI 用 \`era_read_erb\` 读取、\`era_edit_erb\` 写盘——它会按原文件编码写回，并先给 dryRun。
- 看到 AI 输出的文本本身是乱码？先停下来查编码，不要继续改。

## 2. 全角 / 半角与缩进
- 台词里的中文标点、日文假名通常是全角；代码指令、变量名、运算符必须是半角。
- 缩进方式（Tab 还是空格、几格）跟原文件一致；不要在改一行时顺手格式化整个函数。
- 每行开头的全角空格在 ERB 里是文本/注释语义的一部分，别乱删。

## 3. 不执行的段：\`[SKIPSTART]\` / \`[SKIPEND]\`
- 这两个标记之间的内容在引擎解析时会被跳过（常用来临时停用旧代码）。你改的台词如果落在里面，看起来改了却不会生效。
- 让 AI 检查「目标行是否在跳过段内」；自己也可以在文件里搜 \`SKIPSTART\`。

## 4. 指令使用习惯
- 优先用最常见、文档里明确的指令（\`PRINT\` 家族、\`CALLNAME\`、\`IF\` 等）；冷门指令先查 \`era_reference\` 的引入引擎标记，确认你的引擎版本支持。
- 不要凭记忆猜参数顺序；让 AI 查手册后再写。
- 一次只改一处，改完看结构告警/自测结果。

## 5. 改了没生效？
- 先确认是否被 \`SKIPSTART\` 跳过、是否改到了另一份副本（更新目录/备份目录）；
- 再看是否需要重开游戏或清 \`lazyloading.bin\` 缓存；
- 让 AI 看 \`Emuera.log\` / CliDebug JSONL 确认实际执行路径。`,
  },
  {
    id: 'kojo-verify',
    title: '写完怎么验：结构告警、自测与 kojo_check 思路',
    category: 'kojo',
    summary: '先看 ERB 结构告警，再按需跑 era_selftest；游戏自带的 tools/kojo_check 只作检查思路参考，不要依赖它替代人工确认。',
    relatedIds: ['kojo-common-pitfalls', 'engine-start-selftest', 'read-logs'],
    verified: '对照 src/domain/structure.ts、src/tools/selftest.ts 与游戏目录 tools/kojo_check 核对于 2026-12-23',
    credits: ['ingame-faq'],
    body: `## 第一层：结构告警（静态）
- \`era_read_erb\` / \`era_edit_erb\` 等工具会附带结构层面的告警：例如配对指令不完整（\`IF\` 没有 \`ENDIF\` / \`SELECTCASE\` 没有 \`ENDSELECT\`）、行结构可疑、跳过段边界等。
- 写盘后先让 AI 把新的告警读一遍：没有新增告警，再继续下一步。
- 结构告警不是全量编译器：它抓常见结构问题，不替代引擎实测。

## 第二层：自测（动态）
- \`era_selftest\` 可以跑 smoke / fuzz 等自动检查，确认引擎能加载脚本并推进若干步而不崩。
- 推进剧情会碰存档或临时数据，所以它会先请求确认并说明副作用；用隔离目录时更安心。
- 自测里如果出现 \`Emuera.log\` 报错，交给 \`era_log_diagnose\` 看具体文件和行号。

## 第三层：在游戏里人工确认
- 启动引擎（\`era_game_start\`），走到你改的那段情节，确认台词出现、颜色复位、没有串到别的角色。
- 看不到台词时用 CliDebug JSONL 追踪执行到了哪一步，再回头查条件分支。

## 关于 tools/kojo_check
- 游戏目录里可能带有 \`tools/kojo_check\` 之类的口上检查脚本/说明：它反映的是该工程自己的检查习惯与已知坑，可以作为「要检查哪些项」的参考清单。
- 但它不是本插件的依赖，也不能替代引擎加载与人工确认；不要把它的输出当作唯一结论。`,
  },
]