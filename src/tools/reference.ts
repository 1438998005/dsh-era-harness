/**
 * `era_reference` and `era_search_reference`: the offline Emuera command manual.
 *
 * The bundled snapshot covers 410 entries / 740 names from emuera.sk.doc
 * (CC BY-NC 4.0 — see NOTICE-reference.md) and never goes online. Output is
 * bounded: one entry's body is capped at 4,000 chars upstream, a search returns
 * at most `limit` hits, and the name catalog is truncated to its first 300 names.
 *
 * @module dsh-era-harness/tools/reference
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import {
  REFERENCE_ENTRIES,
  REFERENCE_ENTRY_COUNT,
  REFERENCE_FETCHED_AT,
  REFERENCE_NAME_COUNT,
  REFERENCE_SOURCE_SHA,
} from '../domain/reference/data/index.ts'
import {
  findReference,
  formatReferenceEntry,
  formatReferenceHits,
  listResolvableReferenceNames,
  searchReference,
} from '../domain/reference/query.ts'
import {
  BUILTIN_FUNCTION_COUNT,
  BUILTIN_STATEMENT_COUNT,
  describeBuiltin,
  findBuiltin,
} from '../domain/reference/builtins.ts'

/** Names shown when the caller asks for the catalog instead of a query. */
export const CATALOG_NAME_LIMIT = 300
/** Guard against a model echoing a very large query into the output. */
const MAX_LOOKUP_CHARS = 200

/**
 * Render the whole-library catalog, bounded.
 * @returns markdown listing the library facts and the first names.
 */
export function formatReferenceCatalog(): string {
  const all = listResolvableReferenceNames(REFERENCE_ENTRIES)
  const shown = all.slice(0, CATALOG_NAME_LIMIT)
  return [
    `指令库快照：${REFERENCE_ENTRY_COUNT} 条 / 可解析 ${all.length} 个名字（原始索引 ${REFERENCE_NAME_COUNT}，含示例代码记号）`,
    `来源：emuera.sk.doc ${REFERENCE_SOURCE_SHA.slice(0, 8)}（抓取 ${REFERENCE_FETCHED_AT.slice(0, 10)}，CC BY-NC 4.0，非上游全量）`,
    `内建表兜底：emuera-lsp（MIT）内建函数 ${BUILTIN_FUNCTION_COUNT} 个、语句名 ${BUILTIN_STATEMENT_COUNT} 个——快照查不到时只报返回类型/参数个数，不含文档正文`,
    '',
    `名字（前 ${shown.length} / ${all.length}）：`,
    shown.join('、'),
    shown.length < all.length ? `…另有 ${all.length - shown.length} 个名字，用关键词检索` : '',
    '',
    '用法：era_search_reference(query) 检索；era_reference(name) 取完整说明。',
  ].filter(line => line !== '').join('\n')
}

/**
 * Suggest nearby entries for a miss.
 *
 * Only the first (primary) name of each hit is offered: the raw `names` array
 * also carries example-code tokens, and echoing the query itself back as a
 * "similar name" is pure noise.
 *
 * @param query - the name that missed.
 * @param limit - maximum suggestions (default 5).
 * @returns unique primary names, never the query itself.
 */
export function suggestReferenceNames(query: string, limit = 5): string[] {
  const target = query.trim().toUpperCase().replace(/^[#@]/, '')
  const suggestions: string[] = []
  for (const hit of searchReference(REFERENCE_ENTRIES, query, 8)) {
    const label = hit.entry.names[0]
    if (!label || label.toUpperCase().replace(/^[#@]/, '') === target) {
      continue
    }
    if (!suggestions.includes(label)) {
      suggestions.push(label)
    }
    if (suggestions.length >= limit) {
      break
    }
  }
  return suggestions
}

/**
 * Register both reference tools on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param _config - resolved plugin configuration (unused; kept for symmetry).
 */
export function registerReferenceTools(ctx: Context, _config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_reference',
    description:
      '按名字查一条 Emuera 指令 / 预处理器 / 语法条目的完整说明：签名、参数、返回值、'
      + '引入引擎、语义与示例。名字大小写不敏感，带不带 #/@ 前缀都行（LOCALSIZE = #LOCALSIZE）。'
      + '内置 410 条快照（emuera.sk.doc，非上游全量），完全离线；快照未收的内建名字由 emuera-lsp（MIT）内建表确认是函数还是语句，并给出返回类型与参数个数。写 EraBasic 前不确定参数顺序、'
      + '位置规则或哪个引擎才有，就先查这里；找不到时它会给出相近名字。',
    parameters: {
      name: { type: 'string', required: true, description: '指令名，如 SETCOLOR、LOCALSIZE、#DIM；不要带参数列表' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean' },
          name: { type: 'string' },
          pageId: { type: 'json' },
          title: { type: 'string' },
          names: { type: 'array', items: { type: 'string' } },
          markdown: { type: 'string' },
          suggestions: { type: 'array', items: { type: 'string' } },
          builtin: { type: 'string' },
        },
      },
      render: (_args, value) => {
        if (value.found !== true) {
          const suggestions = value.suggestions ?? []
          const builtin = value.builtin ?? ''
          return [{
            type: 'text',
            text: `指令库里没有名为 ${value.name} 的条目。`
              + (builtin.length > 0 ? `\n内建表确认：${builtin}。快照不是上游全量，完整说明请查在线文档或做引擎实测。` : '')
              + (suggestions.length > 0 ? `\n相近名字：${suggestions.join('、')}` : '')
              + '\n用 era_search_reference 按关键词检索，或省略 query 看目录。',
          }]
        }
        return [{
          type: 'text',
          text: `${value.markdown ?? ''}\n\n— 快照 ${REFERENCE_SOURCE_SHA.slice(0, 8)} · CC BY-NC 4.0`,
        }]
      },
    },
    async execute(args) {
      const name = args.name.trim()
      if (name.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`name: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      const found = findReference(REFERENCE_ENTRIES, name)
      if (found === undefined) {
        const builtin = findBuiltin(name)
        return {
          found: false,
          name,
          pageId: null,
          title: '',
          names: [],
          markdown: '',
          suggestions: suggestReferenceNames(name),
          builtin: builtin === undefined ? '' : describeBuiltin(builtin),
        }
      }
      return {
        found: true,
        name: found.name,
        pageId: found.entry.pageId ?? found.entry.id,
        title: found.entry.title,
        names: [...found.entry.names],
        markdown: formatReferenceEntry(found.entry),
        suggestions: [],
        builtin: '',
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_search_reference',
    description:
      '在内置 Emuera 指令索引（名字 / 标题 / 正文关键词）里检索，返回命中条目与上下文片段，'
      + '完全离线。覆盖 Reference API + Emuera 语法/规格 + tutorial，同一页最多占 2 个结果位。'
      + '快照未收的内建名字会在零命中时附 emuera-lsp 内建表确认。'
      + '省略 query 时返回库信息与名字目录（前 300 个）。检索只给概要，取完整说明用 era_reference。',
    parameters: {
      query: { type: 'string', description: '关键词，如 颜色、PRINT、LOCALSIZE、存档；省略则看目录' },
      limit: { type: 'number', description: '返回条数 1-50，默认 8' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string' },
          count: { type: 'number' },
          catalog: { type: 'boolean' },
          markdown: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.markdown ?? '' }],
    },
    async execute(args) {
      const query = (args.query ?? '').trim()
      if (query === '') {
        return { query: '', count: 0, catalog: true, markdown: formatReferenceCatalog() }
      }
      if (query.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`query: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      const requested = args.limit ?? 8
      if (!Number.isFinite(requested) || requested <= 0) {
        throw new ToolArgsError(['limit: must be a positive number between 1 and 50'])
      }
      const limit = Math.min(50, Math.floor(requested))
      const hits = searchReference(REFERENCE_ENTRIES, query, limit)
      let markdown = formatReferenceHits(hits, query)
      if (hits.length === 0) {
        const builtin = findBuiltin(query)
        if (builtin !== undefined) {
          markdown += `\n内建表确认：${describeBuiltin(builtin)}；快照里没有它的完整说明。`
        }
      }
      return {
        query,
        count: hits.length,
        catalog: false,
        markdown,
      }
    },
  }))
}
