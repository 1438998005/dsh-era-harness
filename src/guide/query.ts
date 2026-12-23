import type { GuideArticle, GuideCategory, GuideData, GuideSearchHit } from './types.ts'
import { GUIDE_ARTICLES, GUIDE_ARTICLES_BY_ID, GUIDE_DATA } from './data/index.ts'

/** List articles in display order, optionally filtered by category. */
export function listByCategory(category?: GuideCategory, data: GuideData = GUIDE_DATA): GuideArticle[] {
  const all = data.articles
  if (category === undefined) return [...all]
  return all.filter(article => article.category === category)
}

/** Look up one article by id. */
export function getArticle(id: string): GuideArticle | undefined {
  return GUIDE_ARTICLES_BY_ID[id]
}

/** Every article id in declaration order. */
export function listArticleIds(): string[] {
  return GUIDE_ARTICLES.map(article => article.id)
}

/** Collapse whitespace and strip the most common markdown markers for snippets. */
function plainText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function snippetAround(text: string, needle: string, radius = 44): string {
  const flat = plainText(text)
  const lower = flat.toLowerCase()
  const index = needle === '' ? -1 : lower.indexOf(needle.toLowerCase())
  if (index < 0) return flat.slice(0, radius * 2)
  const from = Math.max(0, index - radius)
  const to = Math.min(flat.length, index + needle.length + radius)
  return (from > 0 ? '…' : '') + flat.slice(from, to) + (to < flat.length ? '…' : '')
}

interface Candidate {
  kind: GuideSearchHit['kind']
  id: string
  title: string
  /** Fields with their match weight. */
  fields: Array<[string, number]>
  /** Text used for the snippet, and the needle to center it on. */
  snippetSource: string
}

function scoreCandidate(candidate: Candidate, tokens: string[]): { score: number; matched: string[] } {
  let score = 0
  const matched: string[] = []
  for (const token of tokens) {
    let tokenScore = 0
    for (const [text, weight] of candidate.fields) {
      if (text.toLowerCase().includes(token)) tokenScore += weight
    }
    if (tokenScore > 0) {
      score += tokenScore
      matched.push(token)
    }
  }
  return { score, matched }
}

/**
 * Search the whole guide (articles, glossary, knowledge cards, manual groups,
 * tour items). Multi-token queries accumulate score across tokens; results are
 * ordered by score (descending) and declaration order on ties. Pure function.
 */
export function searchGuide(query: string, data: GuideData = GUIDE_DATA, limit = 20): GuideSearchHit[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const candidates: Candidate[] = []
  for (const article of data.articles) {
    candidates.push({
      kind: 'article',
      id: article.id,
      title: article.title,
      fields: [
        [article.title, 12],
        [article.id, 4],
        [article.summary, 6],
        [article.body, 2],
      ],
      snippetSource: article.summary + ' ' + article.body,
    })
  }
  for (const entry of data.glossary) {
    candidates.push({
      kind: 'glossary',
      id: entry.term,
      title: entry.term,
      fields: [
        [entry.term, 12],
        ...(entry.aliases ?? []).map((alias): [string, number] => [alias, 10]),
        [entry.short, 6],
        [entry.body, 3],
      ],
      snippetSource: entry.short + ' ' + entry.body,
    })
  }
  for (const card of data.knowledgePlain) {
    candidates.push({
      kind: 'knowledge',
      id: card.knowledgeId,
      title: card.title,
      fields: [
        [card.title, 8],
        [card.oneLiner, 5],
        [card.whyItMatters, 3],
        [card.whenToAskAI, 3],
      ],
      snippetSource: card.oneLiner,
    })
  }
  for (const group of data.manualGroups) {
    candidates.push({
      kind: 'manual',
      id: group.id,
      title: group.title,
      fields: [
        [group.title, 8],
        [group.whatYouLearn, 4],
        [group.queries.join(' '), 6],
      ],
      snippetSource: group.whatYouLearn,
    })
  }
  for (const item of data.tour) {
    candidates.push({
      kind: 'tour',
      id: item.id,
      title: item.groupTitle + '：' + item.where.slice(0, 24),
      fields: [
        [item.groupTitle, 5],
        [item.where, 4],
        [item.how, 4],
        [item.tip, 2],
      ],
      snippetSource: item.how + ' ' + item.tip,
    })
  }

  const scored: Array<{ hit: GuideSearchHit; score: number; order: number }> = []
  candidates.forEach((candidate, order) => {
    const { score, matched } = scoreCandidate(candidate, tokens)
    // Require at least half of the tokens to match for multi-token queries.
    if (matched.length === 0) return
    if (tokens.length > 1 && matched.length < Math.ceil(tokens.length / 2)) return
    scored.push({
      hit: {
        kind: candidate.kind,
        id: candidate.id,
        title: candidate.title,
        snippet: snippetAround(candidate.snippetSource, matched[0] ?? ''),
      },
      score,
      order,
    })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  return scored.slice(0, limit).map(entry => entry.hit)
}

/** Format one article as readable plain text (used by the Host `era_guide` tool). */
export function formatArticleText(article: GuideArticle): string {
  const lines = [`# ${article.title}`, `（${article.category} · ${article.id}）`, '', article.summary, '', article.body]
  if (article.relatedIds !== undefined && article.relatedIds.length > 0) {
    lines.push('', `相关文章：${article.relatedIds.join('、')}`)
  }
  lines.push('', `核验：${article.verified}`)
  return lines.join('\n')
}