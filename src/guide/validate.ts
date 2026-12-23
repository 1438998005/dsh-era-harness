import type { GuideData } from './types.ts'

/** External facts the validator cannot know from the guide data alone. */
export interface GuideValidationOptions {
  /** Existing embedded knowledge ids (`KNOWLEDGE_ENTRIES.map(e => e.id)`). */
  knowledgeIds: readonly string[]
  /** Whether a manual query hits at least one entry in the reference snapshot. */
  referenceHasQuery: (query: string) => boolean
  /** Extra forbidden terms; defaults to a small R18 blacklist. */
  forbiddenWords?: readonly string[]
}

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SUMMARY_MAX = 80
const BODY_MAX = 8192
const DEFAULT_FORBIDDEN = ['露骨', '色情', '性交', '强奸', '乱伦', '调教', '裸体', '做爱', '淫乱']
const EXAMPLE_CONSERVATIVE = /先别改|先不要改|不改文件|只读|先不要修改|先不要写|请|帮我/
const PLACEHOLDER = /\b(TODO|TBD|FIXME)\b|lorem ipsum/i

/**
 * Validate the whole guide dataset. Returns a list of human-readable issues;
 * empty array means valid. Pure and dependency-free so tests, build scripts and
 * (if ever needed) the Client can call it.
 */
export function validateGuideData(data: GuideData, options: GuideValidationOptions): string[] {
  const issues: string[] = []
  const forbidden = [...DEFAULT_FORBIDDEN, ...(options.forbiddenWords ?? [])]
  const knowledgeIds = new Set(options.knowledgeIds)

  // --- articles ---------------------------------------------------------
  const articleIds = new Set<string>()
  for (const article of data.articles) {
    const where = `article:${article.id}`
    if (!KEBAB.test(article.id)) issues.push(`${where}: id must be kebab-case`)
    if (articleIds.has(article.id)) issues.push(`${where}: duplicate id`)
    articleIds.add(article.id)
    if (article.title.trim() === '') issues.push(`${where}: title is empty`)
    if (article.summary.trim() === '') issues.push(`${where}: summary is empty`)
    if (article.summary.length > SUMMARY_MAX) {
      issues.push(`${where}: summary is ${article.summary.length} chars (> ${SUMMARY_MAX})`)
    }
    if (article.body.trim() === '') issues.push(`${where}: body is empty`)
    if (article.body.length > BODY_MAX) {
      issues.push(`${where}: body is ${article.body.length} chars (> ${BODY_MAX})`)
    }
    if (article.verified.trim() === '') issues.push(`${where}: verified is empty`)
    if (!data.categories.some(category => category.id === article.category)) {
      issues.push(`${where}: unknown category ${article.category}`)
    }
    for (const id of article.relatedIds ?? []) {
      if (!articleIds.has(id) && !data.articles.some(a => a.id === id)) {
        issues.push(`${where}: relatedId ${id} does not exist`)
      }
      if (id === article.id) issues.push(`${where}: relatedIds must not reference itself`)
    }
    for (const credit of article.credits ?? []) {
      if (!data.credits.some(c => c.id === credit)) {
        issues.push(`${where}: credit ${credit} does not exist`)
      }
    }
    if (PLACEHOLDER.test(article.body) || PLACEHOLDER.test(article.title) || PLACEHOLDER.test(article.summary)) {
      issues.push(`${where}: contains placeholder text`)
    }
    for (const term of forbidden) {
      if (article.body.includes(term) || article.title.includes(term) || article.summary.includes(term)) {
        issues.push(`${where}: contains forbidden term "${term}"`)
      }
    }
  }

  // --- glossary ---------------------------------------------------------
  const terms = new Set<string>()
  for (const entry of data.glossary) {
    const where = `glossary:${entry.term}`
    if (entry.term.trim() === '') issues.push('glossary: empty term')
    if (terms.has(entry.term)) issues.push(`${where}: duplicate term`)
    terms.add(entry.term)
    if (entry.short.trim() === '') issues.push(`${where}: short is empty`)
    if (entry.body.trim() === '') issues.push(`${where}: body is empty`)
    for (const term of forbidden) {
      if (entry.short.includes(term) || entry.body.includes(term)) issues.push(`${where}: contains forbidden term "${term}"`)
    }
    if (PLACEHOLDER.test(entry.body) || PLACEHOLDER.test(entry.short)) issues.push(`${where}: contains placeholder text`)
  }
  for (const entry of data.glossary) {
    for (const other of entry.seeAlso ?? []) {
      if (!terms.has(other)) issues.push(`glossary:${entry.term}: seeAlso ${other} does not exist`)
    }
  }

  // --- knowledge plain cards -------------------------------------------
  const cardIds = new Set<string>()
  for (const card of data.knowledgePlain) {
    const where = `knowledgePlain:${card.knowledgeId}`
    if (cardIds.has(card.knowledgeId)) issues.push(`${where}: duplicate knowledgeId`)
    cardIds.add(card.knowledgeId)
    if (!knowledgeIds.has(card.knowledgeId)) issues.push(`${where}: knowledgeId does not exist in embedded knowledge`)
    for (const field of ['title', 'oneLiner', 'whyItMatters', 'whenToAskAI'] as const) {
      if (card[field].trim() === '') issues.push(`${where}: ${field} is empty`)
    }
    for (const term of forbidden) {
      if (card.oneLiner.includes(term)) issues.push(`${where}: contains forbidden term "${term}"`)
    }
  }

  // --- manual groups ----------------------------------------------------
  const manualIds = new Set<string>()
  for (const group of data.manualGroups) {
    const where = `manual:${group.id}`
    if (!KEBAB.test(group.id)) issues.push(`${where}: id must be kebab-case`)
    if (manualIds.has(group.id)) issues.push(`${where}: duplicate id`)
    manualIds.add(group.id)
    if (!articleIds.has(group.articleId)) issues.push(`${where}: articleId ${group.articleId} does not exist`)
    if (group.queries.length === 0) issues.push(`${where}: queries is empty`)
    let hits = 0
    for (const query of group.queries) {
      if (options.referenceHasQuery(query)) hits++
      else issues.push(`${where}: query "${query}" matches 0 reference entries`)
    }
    if (group.queries.length > 0 && hits === 0) issues.push(`${where}: no query matches the reference`)
    for (const field of ['title', 'whatYouLearn'] as const) {
      if (group[field].trim() === '') issues.push(`${where}: ${field} is empty`)
    }
  }

  // --- tour -------------------------------------------------------------
  const tourIds = new Set<string>()
  for (const item of data.tour) {
    const where = `tour:${item.id}`
    if (tourIds.has(item.id)) issues.push(`${where}: duplicate id`)
    tourIds.add(item.id)
    for (const field of ['group', 'groupTitle', 'where', 'how', 'tip', 'verified'] as const) {
      if (item[field].trim() === '') issues.push(`${where}: ${field} is empty`)
    }
    for (const term of forbidden) {
      if (item.how.includes(term) || item.tip.includes(term)) issues.push(`${where}: contains forbidden term "${term}"`)
    }
  }

  // --- examples ---------------------------------------------------------
  if (data.examples.length < 5) issues.push(`examples: only ${data.examples.length} (< 5)`)
  const exampleIds = new Set<string>()
  for (const example of data.examples) {
    const where = `example:${example.id}`
    if (exampleIds.has(example.id)) issues.push(`${where}: duplicate id`)
    exampleIds.add(example.id)
    if (example.title.trim() === '') issues.push(`${where}: title is empty`)
    if (example.text.trim() === '') issues.push(`${where}: text is empty`)
    if (!EXAMPLE_CONSERVATIVE.test(example.text)) {
      issues.push(`${where}: should carry a conservative constraint or explicit action`)
    }
  }

  // --- credits / categories ---------------------------------------------
  const creditIds = new Set<string>()
  for (const credit of data.credits) {
    if (creditIds.has(credit.id)) issues.push(`credit:${credit.id}: duplicate id`)
    creditIds.add(credit.id)
    if (credit.label.trim() === '' || credit.note.trim() === '') issues.push(`credit:${credit.id}: empty label/note`)
  }
  const categoryIds = new Set<string>()
  for (const category of data.categories) {
    if (categoryIds.has(category.id)) issues.push(`category:${category.id}: duplicate id`)
    categoryIds.add(category.id)
    if (category.title.trim() === '' || category.description.trim() === '') {
      issues.push(`category:${category.id}: empty title/description`)
    }
  }
  for (const category of data.categories) {
    if (!data.articles.some(article => article.category === category.id)) {
      issues.push(`category:${category.id}: has no articles`)
    }
  }

  return issues
}