/**
 * Guide & tutorial content model (pure types, no runtime dependencies).
 *
 * Everything here is compiled twice from the same source:
 * - into the Host build (`lib/guide/**`) for the `era_guide` tool and the
 *   `era-guide` skill / `/era-help` command;
 * - into the browser Client bundle (`lib/client.js`) for the 「Era 工作台」
 *   right-sidebar page, onboarding and tour.
 *
 * Content policy: original summaries only, never copied tutorial text or
 * template ERB; sources are named by `credits` ids. No game version numbers
 * are hard-coded — say "以现场 ERB/DIM.ERH 为准" instead.
 */

/** Top-level categories shown as tabs in the guide page. */
export type GuideCategory = 'basics' | 'kojo' | 'self' | 'workflow' | 'faq'

/** Article medium: the two parallel rails plus general/workflow/FAQ. */
export interface GuideArticle {
  /** kebab-case unique id. */
  id: string
  title: string
  category: GuideCategory
  /** One-line summary, ≤ 80 characters. */
  summary: string
  /** Markdown-ish body: paragraphs, `-` bullets, `1.` steps, `##` headings. */
  body: string
  /** Related article ids (must exist). */
  relatedIds?: string[]
  /** Credit ids from `credits.ts`. */
  credits?: string[]
  /** How/where this content was verified, with a date. */
  verified: string
}

/** A glossary term. */
export interface GlossaryEntry {
  term: string
  aliases?: string[]
  /** One sentence explanation. */
  short: string
  body: string
  seeAlso?: string[]
}

/** Plain-language companion card for one embedded knowledge entry. */
export interface KnowledgeCard {
  /** Must match an existing `KNOWLEDGE_ENTRIES` id. */
  knowledgeId: string
  title: string
  oneLiner: string
  whyItMatters: string
  whenToAskAI: string
}

/** A curated reading group over the bundled `era_reference` manual. */
export interface ManualGroup {
  id: string
  title: string
  whatYouLearn: string
  /** Keywords passed to `era_reference` / `era_search_reference`; each should hit. */
  queries: string[]
  articleId: string
}

/** One item of the real-dsh-UI tour. */
export interface TourItem {
  id: string
  /** Stable group id, e.g. 'mode-picker'. */
  group: string
  /** Human name of the group. */
  groupTitle: string
  /** Where to find it. */
  where: string
  /** What happens when you click / use it. */
  how: string
  tip: string
  verified: string
}

/** A prefill-able example prompt. */
export interface ExamplePrompt {
  id: string
  title: string
  text: string
  note?: string
}

/** One external source listed in the credits panel. */
export interface CreditEntry {
  id: string
  label: string
  note: string
}

/** Category display metadata (labels, colors handled by the UI). */
export interface GuideCategoryMeta {
  id: GuideCategory
  title: string
  description: string
}

/** Aggregated guide data. */
export interface GuideData {
  articles: readonly GuideArticle[]
  glossary: readonly GlossaryEntry[]
  knowledgePlain: readonly KnowledgeCard[]
  manualGroups: readonly ManualGroup[]
  tour: readonly TourItem[]
  examples: readonly ExamplePrompt[]
  credits: readonly CreditEntry[]
  categories: readonly GuideCategoryMeta[]
}

/** One hit returned by `searchGuide`. */
export interface GuideSearchHit {
  kind: 'article' | 'glossary' | 'knowledge' | 'manual' | 'tour'
  id: string
  title: string
  snippet: string
}