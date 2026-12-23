/**
 * `era_guide`: read-only access to the beginner guide bundled with the plugin.
 *
 * The guide data is pure TypeScript shared with the Client bundle, so the
 * model and the sidebar page always read the same articles.
 *
 * @module dsh-era-harness/tools/guide
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { GUIDE_ARTICLES, GUIDE_CATEGORIES, GUIDE_DATA } from '../guide/data/index.ts'
import { formatArticleText, getArticle, listByCategory, searchGuide } from '../guide/query.ts'
import type { GuideCategory, GuideSearchHit } from '../guide/types.ts'

const ACTIONS = ['list', 'read', 'search'] as const
type GuideAction = (typeof ACTIONS)[number]
const MAX_LOOKUP_CHARS = 200
const MAX_RESULTS = 20

function isCategory(value: string): value is GuideCategory {
  return GUIDE_CATEGORIES.some(category => category.id === value)
}

function resolveAction(action: string | undefined, id: string, query: string): GuideAction | undefined {
  if (action !== undefined) {
    return (ACTIONS as readonly string[]).includes(action) ? action as GuideAction : undefined
  }
  if (id !== '') return 'read'
  if (query !== '') return 'search'
  return 'list'
}

/** Nearest ids by substring similarity, used when a read target is unknown. */
function suggestIds(id: string): string[] {
  const needle = id.toLowerCase()
  return GUIDE_ARTICLES
    .filter(article => article.id.includes(needle) || needle.includes(article.id) || article.title.toLowerCase().includes(needle))
    .slice(0, 6)
    .map(article => article.id)
}

function renderResults(results: GuideSearchHit[]): string {
  return results
    .map(hit => `- [${hit.kind}] ${hit.title}（${hit.id}）——${hit.snippet}`)
    .join('\n')
}

/**
 * Register `era_guide` on the calling (era preset) scope.
 * @param ctx - plugin context with `tools` injected.
 * @param _config - resolved plugin configuration (unused).
 */
export function registerGuideTools(ctx: Context, _config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_guide',
    description:
      '查看 dsh 版 Era 编辑模式的新手引导与教程（离线、只读）：可列目录、按 id 读文章、按关键词搜索。'
      + '内容覆盖入门与通用、口上线（写口上）、本体线（改工程）、流程与进阶（更新/知识库/全局记忆）、FAQ。'
      + '用户问「怎么做」「这是什么」「从哪开始」或需要逐步讲解时先读对应文章，再用更白话的方式说明；'
      + '讲解本身不要修改任何文件。',
    parameters: {
      action: { type: 'string', description: 'list、read 或 search；省略时按是否给了 id / query 自动判断' },
      id: { type: 'string', description: '文章 id（read 用），例如 choose-mode、kojo-minimal-template；省略可先 list' },
      query: { type: 'string', description: '关键词（search 用），例如 乱码、口上、备份、更新；支持中文与空格分词' },
      category: { type: 'string', description: '按分类过滤 list：basics、kojo、self、workflow、faq' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          message: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                category: { type: 'string' },
                summary: { type: 'string' },
              },
            },
          },
          article: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              category: { type: 'string' },
              summary: { type: 'string' },
              body: { type: 'string' },
              verified: { type: 'string' },
            },
          },
          results: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: { type: 'string' },
                id: { type: 'string' },
                title: { type: 'string' },
                snippet: { type: 'string' },
              },
            },
          },
          suggestions: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) {
          const suggestions = value.suggestions !== undefined && value.suggestions.length > 0
            ? `\n相近 id：${value.suggestions.join('、')}`
            : ''
          return [{ type: 'text', text: `${value.message ?? 'era_guide 调用失败'}${suggestions}` }]
        }
        if (value.action === 'read' && value.article !== undefined) {
          const full = getArticle(value.article.id ?? '')
          return [{ type: 'text', text: full !== undefined ? formatArticleText(full) : (value.article.body ?? '') }]
        }
        if (value.action === 'search') {
          const results = (value.results ?? []) as GuideSearchHit[]
          const head = value.message ?? `搜索到 ${results.length} 条结果：`
          return [{ type: 'text', text: results.length === 0 ? head : `${head}\n\n${renderResults(results)}` }]
        }
        const items = value.items ?? []
        const head = value.message ?? `指南文章（${items.length} 篇）：`
        const lines = items.map(item => `- [${item.category}] ${item.title}（${item.id}）——${item.summary}`)
        return [{ type: 'text', text: `${head}\n\n${lines.join('\n')}` }]
      },
    },
    async execute(args) {
      const id = (args.id ?? '').trim()
      const query = (args.query ?? '').trim()
      const actionInput = (args.action ?? '').trim().toLowerCase()
      if (id.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`id: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      if (query.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`query: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      const action = resolveAction(actionInput === '' ? undefined : actionInput, id, query)
      if (action === undefined) {
        return {
          ok: false,
          action: actionInput,
          message: `未知 action：${actionInput}。可用：list、read、search。`,
          items: [],
          results: [],
          suggestions: [],
        }
      }

      if (action === 'list') {
        const categoryInput = (args.category ?? '').trim().toLowerCase()
        if (categoryInput !== '' && !isCategory(categoryInput)) {
          return {
            ok: false,
            action,
            message: `未知 category：${categoryInput}。可用：${GUIDE_CATEGORIES.map(item => item.id).join('、')}。`,
            items: [],
            results: [],
            suggestions: [],
          }
        }
        const articles = listByCategory(categoryInput === '' ? undefined : categoryInput, GUIDE_DATA)
        const label = categoryInput === '' ? '全部' : (GUIDE_CATEGORIES.find(item => item.id === categoryInput)?.title ?? categoryInput)
        return {
          ok: true,
          action,
          message: `Era 上手指南 · ${label}（${articles.length} 篇 / 共 ${GUIDE_ARTICLES.length} 篇，离线）：`,
          items: articles.map(article => ({
            id: article.id,
            title: article.title,
            category: article.category,
            summary: article.summary,
          })),
          results: [],
          suggestions: [],
        }
      }

      if (action === 'read') {
        if (id === '') {
          return {
            ok: false,
            action,
            message: 'read 需要提供 id。可先用 action: "list" 查看目录。',
            items: [],
            results: [],
            suggestions: [],
          }
        }
        const article = getArticle(id)
        if (article === undefined) {
          return {
            ok: false,
            action,
            message: `指南里没有 id 为「${id}」的文章。`,
            items: [],
            results: [],
            suggestions: suggestIds(id),
          }
        }
        return {
          ok: true,
          action,
          message: '',
          article: {
            id: article.id,
            title: article.title,
            category: article.category,
            summary: article.summary,
            body: article.body,
            verified: article.verified,
          },
          items: [],
          results: [],
          suggestions: [],
        }
      }

      if (query === '') {
        return {
          ok: false,
          action,
          message: 'search 需要提供 query（关键词）。',
          items: [],
          results: [],
          suggestions: [],
        }
      }
      const hits = searchGuide(query, GUIDE_DATA, MAX_RESULTS)
      return {
        ok: true,
        action,
        message: hits.length === 0
          ? `没有找到与「${query}」相关的条目。可以换个关键词，或先用 action: "list" 看目录。`
          : `搜索「${query}」命中 ${hits.length} 条：`,
        items: [],
        results: hits.map(hit => ({ kind: hit.kind, id: hit.id, title: hit.title, snippet: hit.snippet })),
        suggestions: [],
      }
    },
  }))
}