import type { KnowledgeCard } from '../types.ts'

/**
 * Plain-language companions for the 8 embedded knowledge entries.
 *
 * These are original one-liners, not excerpts of the knowledge bodies. The
 * `knowledgeId` values must exist in `src/domain/knowledge/data/index.ts`.
 */
export const GUIDE_KNOWLEDGE_PLAIN: readonly KnowledgeCard[] = [
  {
    knowledgeId: 'interpreter-encoding-discipline',
    title: '解释器怎么读写文件：编码纪律',
    oneLiner: 'Emuera 读写文件时对编码很敏感：同一个工程里 CP932 和 UTF-8 都可能出现，不能一概按 UTF-8 处理。',
    whyItMatters: '编码判断错了，轻则乱码，重则整个脚本加载失败或被写坏；而且坏了很难恢复。',
    whenToAskAI: '准备改含中文/日文的 ERB、看到乱码、或要从别的编辑器复制文本进 ERB 时。',
  },
  {
    knowledgeId: 'update-merge-gates',
    title: '更新合并前的总闸门（G1–G8）',
    oneLiner: '导入或合并外部更新前要过一组检查闸门：编码、版本、冲突、保护路径等，任一不过就停下来先处理。',
    whyItMatters: '跳过闸门直接覆盖会丢本地改动、破坏存档兼容或把受保护目录改坏。',
    whenToAskAI: '做一键更新、手动合并上游包、或改完发现和上游重叠时。',
  },
  {
    knowledgeId: 'kojo-structure-contracts',
    title: '口上结构契约：K 编号、M_KOJO 命名与分发',
    oneLiner: '口上不是随便写个函数就行：它要遵守角色/事件的编号与命名约定，并通过约定的入口被主流程分发。',
    whyItMatters: '命名或入口不合契约，口上不会触发、会被别的文件覆盖，或者让结构检查报错。',
    whenToAskAI: '新建口上文件、给角色加口上、或怀疑自己写的口上没被调用时。',
  },
  {
    knowledgeId: 'project-structure-discipline',
    title: '工程结构纪律：三层架构、变量槽位与缓存版本',
    oneLiner: '把脚本分成系统/数据/表现三层；全局变量与缓存有槽位和版本约定，不能想加就加。',
    whyItMatters: '破坏分层或占用保留槽位会让后续更新难合并、变量冲突，甚至让存档迁移失败。',
    whenToAskAI: '要新增全局变量、改数据表结构、或决定一段代码该放哪个目录时。',
  },
  {
    knowledgeId: 'main-flow-pipeline',
    title: '主流程与指令生命周期',
    oneLiner: '一局游戏由主循环驱动：训练/指令/回合重置各有固定顺序（如 DOTRAIN、SOURCE_CHECK、TURN_RESET 等阶段）。',
    whyItMatters: '不知道流程顺序，就容易把逻辑加在错误阶段：要么不执行，要么重复执行多次。',
    whenToAskAI: '要接入新指令、改回合开始/结束行为、或查「为什么这段执行了两次」时。',
  },
  {
    knowledgeId: 'obj-qol-conventions',
    title: 'OBJ 数据框架与 QoL 约定',
    oneLiner: '角色/道具等对象的数据访问有一套 OBJ 约定（O_DATA 键、双层派发、存在判定），QoL 扩展要在其之上做。',
    whyItMatters: '绕过 OBJ 约定直接改底层变量，容易破坏存在判定与其它扩展的兼容性。',
    whenToAskAI: '改角色属性、扩展示意/道具行为、或接入 QoL 类功能时。',
  },
  {
    knowledgeId: 'version-up-and-save-migration',
    title: '版本升级与存档迁移的时机',
    oneLiner: '升级版本时，变量声明与存档结构可能需要在特定触发点做迁移，而不是一进游戏就随便改。',
    whyItMatters: '迁移时机不对，老存档会读失败或悄悄丢数据。',
    whenToAskAI: '更新上游版本、看到 UPDATE 触发链、或用户反馈读档异常时。',
  },
  {
    knowledgeId: 'erabasic-syntax-directives',
    title: 'EraBasic 函数头指令与局部变量元素数',
    oneLiner: '函数头的 #DIM/#LOCALSIZE 等声明决定局部变量与数组能装多少；容量不够就运行时报错。',
    whyItMatters: '加变量忘记加容量是最常见的「改完报错」原因之一。',
    whenToAskAI: '在函数里新增局部变量/数组、看到容量相关报错、或要查 # 指令写法时。',
  },
]