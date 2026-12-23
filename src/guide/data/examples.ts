import type { ExamplePrompt } from '../types.ts'

/** 示例句：点一下只预填到草稿，不自动发送。 */
export const GUIDE_EXAMPLES: readonly ExamplePrompt[] = [
  {
    id: 'read-structure',
    title: '带我认识工程（只读）',
    text: '带我认识一下这个 eraTW 工程：先只读，不改文件，告诉我目录结构和该从哪看起。',
    note: '第一句话不知道说什么时，用这句最稳。',
  },
  {
    id: 'make-kojo',
    title: '写一个口上（先结构后动手）',
    text: '我想写一个口上：先给我模板结构和步骤，先不要改文件；确认后再动手。',
    note: '把「一个口上」可以替换成具体角色或场景。',
  },
  {
    id: 'diagnose-log',
    title: '帮我看报错日志',
    text: '帮我看看 Emuera.log 里这条报错是什么意思：先只读诊断，先别改文件，告诉我下一步怎么查。',
    note: '把报错原文贴在后面，效果更好。',
  },
  {
    id: 'edit-self',
    title: '解释一个函数（先不改）',
    text: '先只读，先别改文件：解释一下这个 ERB 函数在做什么（文件路径：____）。',
    note: '把文件路径换成你要问的那个。',
  },
  {
    id: 'explain-more',
    title: '详细解释（指南文章模板）',
    text: '请用更白话、一步一步地解释「{title}」，可以结合我当前工程举例；先不要修改任何文件。',
    note: 'Era 工作台上手指南里每篇文章的「详细解释」按钮用的就是这段模板。',
  },
  {
    id: 'check-update',
    title: '检查 eraTW 更新（只读）',
    text: '先只读检查，先别改文件：看看当前工程有没有可用的 eraTW 更新，给我计划与冲突清单。',
    note: '确认计划后再让它应用；应用前会自动备份。',
  },
]