import type { CreditEntry } from '../types.ts'

/**
 * Source credits for the guide content.
 *
 * Every article that draws on an external tutorial names its credit id here.
 * The repository contains original summaries only — no copied tutorial text,
 * no template ERB bodies.
 */
export const GUIDE_CREDITS: readonly CreditEntry[] = [
  {
    id: 'owo-tutorial',
    label: 'ERA_TW 实用向简易代码教程 0.05（OwO）',
    note: '只参考主题顺序与讲解思路，本仓库全部为原创改写摘要，未转载原文。',
  },
  {
    id: 'paper-snake',
    label: '基础教程 / TW 口上写作教程（纸蛇冰沙）',
    note: '作者注明请勿转载；本仓库不收录原文，只做原创摘要并注明出处。',
  },
  {
    id: 'fes-demo',
    label: '实用进阶功能实例演示 Ver0.3（FES_）',
    note: '只参考进阶功能主题的分类方式，未复制示例代码或原文。',
  },
  {
    id: 'ingame-faq',
    label: 'eraTW 游戏目录内改造 FAQ 与口上相关说明',
    note: '只读参考：用于核对目录习惯与常见坑的术语，不复制游戏文本。',
  },
  {
    id: 'old-era-harness',
    label: '旧 era harness 知识库（13 / 25 / 26 / 37 号）',
    note: '同一作者的旧项目文档：更新、专属知识库、全局记忆与引导设计的来源。',
  },
  {
    id: 'emuera-sk-doc',
    label: 'emuera.sk.doc 离线指令快照（CC BY-NC 4.0）',
    note: '内嵌的 404 条指令说明沿用其许可与署名，见仓库 NOTICE-reference.md。',
  },
  {
    id: 'dsh-source',
    label: 'DeepSeek Harness 0.3.0-rc.2 客户端源码 / 类型声明',
    note: '界面文案、slot 契约与插槽能力均在 2026-12-23 对照本机桌面版源码核对。',
  },
]