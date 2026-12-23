import type { GuideArticle } from '../types.ts'

const VERIFIED = '对照工具注册、policy.ts 与 0.3.0 界面核对于 2026-12-23'

/** FAQ：最常见的使用问题。 */
export const ARTICLES_FAQ: readonly GuideArticle[] = [
  {
    id: 'faq-tools-missing',
    title: '为什么 AI 不调用 era_* 工具 / 看不到指南按钮？',
    category: 'faq',
    summary: '先确认当前会话模式是不是 Era 三模式之一：非 Era 模式下本插件不注册任何工具、不显示任何界面，这是有意的纯净化设计。',
    relatedIds: ['choose-mode', 'install-three-steps'],
    verified: VERIFIED,
    body: `## 先查模式
看输入区上方的模式名称：
- 显示 **标准模式 / 聊天模式 / PTC 模式 / 极简模式 / 创造模式** → 本插件的工具和界面**都不会出现**（有意如此，避免污染日常会话）。
- 显示 **Era 编辑模式 · 本体侧 / 口上侧 / 权限全开** → 工具应已可用。

## 如果已经在 Era 模式
1. 确认插件在 **插件** 页处于启用状态，并尝试刷新插件页。
2. 确认你是用「新会话」选的模式；旧会话可能还停留在切换前的预设。
3. 直接对 AI 说「列出你现在可用的 era_ 工具」，或输入 \`/\` 看有没有 \`/era-help\`。
4. 仍然不行：重启宿主后新开会话再试；还不行就是插件加载异常，保留日志反馈。`,
  },
  {
    id: 'faq-cannot-write',
    title: '为什么 AI 说不能写 / 写盘被拒绝？',
    category: 'faq',
    summary: '常见原因：gameRoot 没配或不对、目标路径在工程根之外、跨了身份（本体侧写口上）、或者你拒绝了确认。',
    relatedIds: ['set-game-root', 'approval-and-boundary', 'choose-mode'],
    verified: VERIFIED,
    body: `按顺序排查：

1. **看错误码**
   - \`ERA_OUT_OF_SCOPE\`：目标路径解析后落在 gameRoot 之外。检查 gameRoot 是否填成了工程根，以及你给的路径是不是另一个副本/备份目录。
   - 提示需要确认但你取消了：草稿仍在，改完再让它写一次。
2. **看是否跨身份**
   - 当前是「本体侧」却要改口上目录（或反过来）：这是正常的跨侧保护，确认框里会请你批准；不想跨就换对应模式。
3. **看 gameRoot**
   - 没填或填错（填成 \`ERB\` 子目录、上次那个副本的路径）都会导致越界。让 AI 说明它认为的工程根是什么，并对照修改。
4. **权限全开也写不了？**
   - 它只放宽到 gameRoot 之内，工程根之外一样会被拒绝；也可能是操作系统文件占用（比如游戏正开着锁住了存档）。`,
  },
  {
    id: 'faq-wrong-mode',
    title: '选错模式了怎么办？',
    category: 'faq',
    summary: '还没发消息的空会话可直接切换模式；已开始的会话建议直接新开一个会话选对模式，避免工具/身份残留。',
    relatedIds: ['choose-mode', 'first-chat'],
    verified: VERIFIED,
    body: `- **空白新会话**（还没发第一句）：点顶部模式名称直接切换。指南按钮、引导提示会立即跟着变化（实测同帧更新）。
- **已经发过消息的会话**：模式记录在会话里，此时重新开一个「新会话」并选对模式最干净。
- 切回标准模式后：本插件的工具与界面立刻消失（零残留），你可以放心继续日常任务。
- 选错身份的典型表现：想让写口上却被「本体侧」拦住 → 换成「Era 编辑模式 · 口上侧」或在新会话里跨侧确认一次。`,
  },
  {
    id: 'faq-log-not-found',
    title: '日志在哪？为什么 AI 说找不到日志？',
    category: 'faq',
    summary: '日志通常在游戏运行后生成于工程根或引擎目录（如 Emuera.log / Analysis.log）；从没启动过就没有日志，只能做静态推断。',
    relatedIds: ['read-logs', 'engine-start-selftest', 'cli-debug'],
    verified: VERIFIED,
    body: `## 常见位置
- \`Emuera.log\` / \`Analysis.log\`：多数整合包放在工程根、\`ERB\` 同级或引擎可执行文件旁边。
- CliDebug JSONL：只有通过 \`era_game_start\` 以调试模式启动后才产生（由插件记录在会话/临时目录）。
- 构建或检查工具的日志：在对应工具自己的输出目录。

## 找不到怎么办
1. 确认你是否**真的运行过游戏并复现了问题**：没启动过就没有新日志。
2. 让 AI 在工程根内按文件名搜索（只读），或直接告诉你看到的日志路径。
3. 还是没有：可以让 AI 启动引擎复现（会先请求确认并说明会写存档/缓存），或者只做静态推断并要求它标明「未验证」。

## 小提示
- 日志里常有乱码：不要用记事本另存为 UTF-8，交给 AI 按原编码读。
- 报错贴出来时带上前后几行与行号，诊断更准。`,
  },
  {
    id: 'faq-game-version',
    title: '游戏版本怎么看？',
    category: 'faq',
    summary: '版本以现场 ERB/DIM.ERH 里的版本常量和引擎可执行文件为准；不要相信过期的文档或记忆里的版本号。',
    relatedIds: ['project-structure', 'profiles-and-config', 'version-update-notes'],
    verified: VERIFIED,
    body: `- **脚本版本**：看 \`ERB/DIM.ERH\`（或等价声明文件）中的版本常量，例如 \`NOW_VERSION\`；整合包还可能把版本写在 README/更新说明里。
- **引擎版本**：看工程里的 Emuera 可执行文件名/目录，或让 AI 用 \`era_profile\` 读取画像。
- 两者可能不同步（换了引擎没换脚本、或反过来），所以报问题时最好两个都说明。
- 本插件的指南**不写死版本号**：任何「最新版是多少」都要以你现场文件与上游说明为准。`,
  },
  {
    id: 'faq-garbled-chinese',
    title: '为什么中文变乱码了？',
    category: 'faq',
    summary: 'ERB 常见 CP932 与 UTF-8(+BOM) 混用；别用编辑器另存转码，坏了靠备份/撤销，读写用 era_read_erb、era_edit_erb。',
    relatedIds: ['kojo-common-pitfalls', 'backup-and-undo', 'faq-cannot-write'],
    verified: '对照内嵌知识 interpreter-encoding-discipline 与 src/domain/encoding.ts 核对于 2026-12-23',
    body: `## 为什么会乱码
- ERB 源文件编码不统一：同一工程里既有 CP932（Shift-JIS），也有 UTF-8（带 BOM 或不带）。
- 用通用编辑器/记事本打开后点「保存」，或手工转码，就会让一整段甚至整个文件变成乱码，而且原始字节已丢失。

## 怎么补救
1. **别再保存**这个文件，先看是否有备份或版本控制。
2. 让 AI 用 \`era_list_backups\` 找最近的备份，再用 \`era_undo_edit\` 撤销（按字节还原）。
3. 如果是更新合并导致的乱码：用 \`era_update_rollback\` 回到更新前，再重新合并。
4. 如果没备份也没提交：尝试让 AI 按原编码重新读取，看能否恢复显示；已经写坏且无备份的只能从上游包重新取原文件并手工合回你的改动。

## 以后怎么避免
- 读写 \`.erb / .erh\` 一律让 AI 用 \`era_read_erb\` / \`era_edit_erb\`（会检测并按原编码写回）。
- 自己看文件用支持编码检测的编辑器，并**不要保存**。
- 新增文本时保持文件编码一致；混排日文/中文时让 AI 写 dryRun 后检查。`,
  },
  {
    id: 'faq-change-not-effective',
    title: '为什么改了代码进游戏没生效？',
    category: 'faq',
    summary: '先排除三类原因：改到副本/备份、代码在跳过段或被没有调用、引擎缓存（lazyloading.bin）没刷新；用日志/CliDebug 确认执行路径。',
    relatedIds: ['kojo-common-pitfalls', 'read-logs', 'cli-debug', 'backup-and-undo'],
    verified: VERIFIED,
    body: `按概率从高到低排查：

1. **改错文件**：工程里可能有多个副本（原版目录、备份目录、整合包目录）。让 AI 确认它写入的绝对路径是不是游戏实际加载的那一份。
2. **在 \`[SKIPSTART]\` 跳过段内**：段内代码不执行；搜索一下目标行附近有没有该标记。
3. **条件永远不满足 / 入口没人调用**：让 AI 用 \`era_symbols\` 查调用点，或在关键分支加临时日志并用 CliDebug 看执行到哪。
4. **缓存没刷新**：\`lazyloading.bin\` 等缓存文件可能让引擎读到旧代码；完全退出后重启引擎（必要时按工程说明清理缓存）。
5. **改的是不会加载的文件**：\`.ERB\` 必须放在引擎会扫描的目录（通常在 \`ERB\` 下）；\`.txt\` 改名成 \`.ERB\` 后编码不对也不会加载。
6. **引擎有报错但你没看到**：看 \`Emuera.log\`；语法错误会导致该文件整体未加载。`,
  },
  {
    id: 'faq-explain-more',
    title: '「详细解释」按钮是怎么回事？怎么让 AI 讲得更白话？',
    category: 'faq',
    summary: 'Era 工作台的上手指南里每篇文章都有「详细解释」按钮：它只把一段请求填进当前会话草稿（不自动发送、不改文件），你可以改完再发。',
    relatedIds: ['first-chat', 'what-is-era-harness'],
    verified: '对照 Client prefill 设计与 0.3.0 inputActions 实测核对于 2026-12-23',
    body: `## 详细解释按钮做什么
- 它把这段话填进当前输入框草稿：
  > 请用更白话、一步一步地解释「<文章标题>」，可以结合我当前工程举例；先不要修改任何文件。
- **不会自动发送**，也不会调用写盘工具；你可以先改一改再回车。
- 如果草稿里已经有内容：没有引用芯片（chips）时会追加到草稿末尾；有引用芯片时用插入接口追加，不破坏引用。
- 当前没有会话上下文时（例如在非会话页），退化为「复制这段提示词」，粘贴到输入框即可。

## 想让解释更好懂
- 补一句你的背景：「我没写过 ERB」「我用过其它脚本语言」「直接给我要改的文件和行号」。
- 让它**结合你工程里的真实例子**：报一个函数名或文件路径，效果比泛泛而谈好。
- 一次只问一个概念；看完后再点下一篇文章的「详细解释」。`,
  },
]