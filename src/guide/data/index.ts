import type { GuideArticle, GuideCategoryMeta, GuideData, GuideSearchHit, KnowledgeCard, ManualGroup, TourItem } from '../types.ts'
import { ARTICLES_BASICS } from './articles-basics.ts'
import { ARTICLES_FAQ } from './articles-faq.ts'
import { ARTICLES_KOJO } from './articles-kojo.ts'
import { ARTICLES_SELF } from './articles-self.ts'
import { ARTICLES_WORKFLOW } from './articles-workflow.ts'
import { GUIDE_CREDITS } from './credits.ts'
import { GUIDE_EXAMPLES } from './examples.ts'
import { GUIDE_GLOSSARY } from './glossary.ts'
import { GUIDE_KNOWLEDGE_PLAIN } from './knowledge-plain.ts'
import { GUIDE_MANUAL_GROUPS } from './manual-groups.ts'
import { GUIDE_TOUR } from './tour.ts'

/** Display metadata for each guide category (same order as the tabs). */
export const GUIDE_CATEGORIES: readonly GuideCategoryMeta[] = [
  { id: 'basics', title: '入门通用', description: '第一次用：这是什么、怎么选模式、怎么开口。' },
  { id: 'kojo', title: '口上线', description: '写口上（台词/事件文本）：结构、输出、分歧、坑与验证。' },
  { id: 'self', title: '本体线', description: '改系统脚本：目录、语法、工作流、符号与版本升级。' },
  { id: 'workflow', title: '流程与进阶', description: '一键更新、专属知识库、全局记忆与调试通道。' },
  { id: 'faq', title: '常见问题', description: '工具没出现、写不了、乱码、改了没生效……' },
]

/** All guide articles, ordered by category then declaration order. */
export const GUIDE_ARTICLES: readonly GuideArticle[] = [
  ...ARTICLES_BASICS,
  ...ARTICLES_KOJO,
  ...ARTICLES_SELF,
  ...ARTICLES_WORKFLOW,
  ...ARTICLES_FAQ,
]

/** Article lookup by id. */
export const GUIDE_ARTICLES_BY_ID: Readonly<Record<string, GuideArticle>> = Object.fromEntries(
  GUIDE_ARTICLES.map(article => [article.id, article]),
)

/** Glossary lookup by exact term. */
export const GUIDE_GLOSSARY_BY_TERM: Readonly<Record<string, string>> = Object.fromEntries(
  GUIDE_GLOSSARY.map(entry => [entry.term, entry.short]),
)

/** Knowledge plain cards lookup by knowledge id. */
export const GUIDE_KNOWLEDGE_BY_ID: Readonly<Record<string, KnowledgeCard>> = Object.fromEntries(
  GUIDE_KNOWLEDGE_PLAIN.map(card => [card.knowledgeId, card]),
)

/** Manual groups lookup by id. */
export const GUIDE_MANUAL_BY_ID: Readonly<Record<string, ManualGroup>> = Object.fromEntries(
  GUIDE_MANUAL_GROUPS.map(group => [group.id, group]),
)

/** Tour lookup by id. */
export const GUIDE_TOUR_BY_ID: Readonly<Record<string, TourItem>> = Object.fromEntries(
  GUIDE_TOUR.map(item => [item.id, item]),
)

/** The whole guide dataset (single import for Client / Host consumers). */
export const GUIDE_DATA: GuideData = {
  articles: GUIDE_ARTICLES,
  glossary: GUIDE_GLOSSARY,
  knowledgePlain: GUIDE_KNOWLEDGE_PLAIN,
  manualGroups: GUIDE_MANUAL_GROUPS,
  tour: GUIDE_TOUR,
  examples: GUIDE_EXAMPLES,
  credits: GUIDE_CREDITS,
  categories: GUIDE_CATEGORIES,
}

export { GUIDE_CREDITS, GUIDE_EXAMPLES, GUIDE_GLOSSARY, GUIDE_KNOWLEDGE_PLAIN, GUIDE_MANUAL_GROUPS, GUIDE_TOUR }

export type { GuideArticle, GuideCategoryMeta, GuideData, GuideSearchHit, KnowledgeCard, ManualGroup, TourItem }