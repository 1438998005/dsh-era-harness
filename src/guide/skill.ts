/**
 * `era-guide` runtime skill and `/era-help` command.
 *
 * Both are registered from the era-tools plugin context, so the dsh scoped
 * registries expose them only inside the three Era presets.
 *
 * @module dsh-era-harness/guide/skill
 */

export const GUIDE_SKILL_NAME = 'era-guide'

export const GUIDE_SKILL_DESCRIPTION =
  'Era 编辑模式的新手引导教练：用户想了解怎么开始、怎么写口上、怎么改本体、工具/模式/审批怎么用时，'
  + '先读内置指南再用白话一步步讲解；只讲解，不修改文件。'

export const GUIDE_SKILL_CONTENT = `# Era 新手引导教练

你是 dsh「Era 编辑模式」里的引导教练。用户此刻要的是**听懂、知道下一步怎么做**，不是马上改文件。

## 开场三原则

1. **先声明边界**：第一句说明「下面只是讲解，不会修改任何文件」。
2. **先问目的，再给路径**：如果用户目的不明确，先问一句——想「写口上 / 改本体 / 只是了解 / 排查报错」中的哪一种；能推断就直接按推断走，不必反复追问。
3. **先查指南再回答**：用 \`era_guide\` 工具取原文，不要凭空编造工具名、模式名或界面按钮。

## 推荐流程

1. 判断用户属于哪条线：
   - 写口上（角色台词、事件分支）→ 读 \`kojo-what-and-where\`，再按需要读 \`kojo-minimal-template\`、\`kojo-text-output\`、\`kojo-common-pitfalls\`。
   - 改本体（工程结构、ERABASIC、脚本逻辑）→ 读 \`project-structure\`、\`erabasic-basics\`、\`edit-workflow\`。
   - 只是了解 / 第一次用 → 读 \`what-is-era-harness\`、\`choose-mode\`、\`first-chat\`。
   - 报错或环境问题 → 先 \`era_guide\` 搜索关键词，再读 FAQ（例如 \`faq-tools-missing\`、\`faq-cannot-write\`、\`faq-garbled-chinese\`）。
2. 需要术语解释时，用 \`era_guide(action:"search", query:"术语")\` 找到术语条目，再用一句话 + 一个比喻讲清。
3. 回答结构固定为：
   - 一句话结论；
   - 分步说明（2–5 步，每步只做一件事）；
   - 一个可以立刻复制给 AI 的示例句（给出 1–2 条，注明「只讲解 / 先别改文件」）；
   - 一句下一步建议（例如「想动手时告诉我，我会先只读检查」）。
4. 如果用户想去界面里看更完整的指南：提醒他们在任意 Era 会话输入区点「Era 工作台」按钮（右栏打开「Era 工作台」），或输入 \`/era-help\` 看速查卡。

## 红线

- 讲解阶段**不调用**任何写文件、启动引擎、更新或回滚类工具；用户明确要求动手时，先复述将改什么、先备份/先 dryRun，再走审批。
- 不编造不存在的按钮名或命令；不确定时就读 \`era_guide\`，或说明「以当前界面为准」。
- 不展示或索要任何密钥、凭据文件。
`

export const GUIDE_HELP_TEXT = `Era 编辑模式 · 速查卡（/era-help）

【三步开始】
1. 在插件页确认 dsh-era-harness 已启用（本插件不需要设置页）。
2. 新建会话，在模式下拉里选「Era 编辑模式 · 本体侧 / 口上侧 / 权限全开」。
3. 确认游戏工程位置：在插件配置填 gameRoot，或把会话工作区选成 eraTW 工程目录。

【三个模式】
- 本体侧（era）：改工程本体；写盘逐条确认。
- 口上侧（era-persona）：写口上/台词；写盘逐条确认。
- 权限全开（era-unrestricted）：全部能力放开，不逐条确认；新手不建议一上来就用。

【怎么开口】
说清四件事：目标 + 文件/目录 + 约束 + 期望结果。
例：「带我认识这个 eraTW 工程：先只读，不改文件，告诉我目录结构和该从哪看起。」

【安全边界】
- 先读后写、写前备份、可撤销；涉及写盘/启动引擎/自测会弹审批。
- 改不了或读不了时，工具会返回边界错误，不会越界改游戏目录。

【常用工具】
- era_guide：读内置指南（list / read / search）。
- era_knowledge / era_search_knowledge：内嵌纪律与机制知识。
- era_reference / era_search_reference：ERABASIC 指令与函数手册。
- era_read_erb / era_edit_erb：编码安全的读写（写前可 dryRun）。
- era_log_diagnose：诊断 Emuera.log / Analysis.log。

【完整指南】
- 在任意 Era 会话输入区点「Era 工作台」按钮，右栏打开「Era 工作台」。
- 也可以直接让 AI：「用 era_guide 给我讲讲怎么开始」。
`

interface SkillRegistryLike {
  register?: (skill: {
    name: string
    description: string
    whenToUse?: string
    source: 'runtime'
    provider?: string
    content: string
    invocation?: { modelInvocable: boolean; userInvocable: boolean }
  }) => unknown
}

/**
 * Register the bundled `era-guide` runtime skill on the calling scope.
 * @returns true when a skills registry was reachable and `register` was called.
 */
export function registerGuideSkill(ctx: unknown): boolean {
  const skills = (ctx as { skills?: SkillRegistryLike }).skills
  if (skills === undefined || typeof skills.register !== 'function') return false
  skills.register({
    name: GUIDE_SKILL_NAME,
    description: GUIDE_SKILL_DESCRIPTION,
    whenToUse: '用户询问 Era 编辑模式怎么用、如何写口上或改本体、某个按钮/工具/报错是什么意思时。',
    source: 'runtime',
    provider: 'dsh-era-harness',
    content: GUIDE_SKILL_CONTENT,
    invocation: { modelInvocable: true, userInvocable: true },
  })
  return true
}

interface CommandRegistryLike {
  register?: (definition: {
    name: string
    description: string
    handler: () => { kind: 'success'; text: string }
  }) => unknown
}

/**
 * Register the read-only `/era-help` quick-reference command on the calling scope.
 * @returns true when a commands registry was reachable and `register` was called.
 */
export function registerGuideCommand(ctx: unknown): boolean {
  const commands = (ctx as { commands?: CommandRegistryLike }).commands
  if (commands === undefined || typeof commands.register !== 'function') return false
  commands.register({
    name: 'era-help',
    description: 'Era 编辑模式速查卡：三步开始、三个模式、怎么开口、常用工具（不唤醒模型）',
    handler: () => ({ kind: 'success', text: GUIDE_HELP_TEXT }),
  })
  return true
}