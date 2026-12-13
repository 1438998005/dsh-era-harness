/**
 * `era_knowledge` and `era_search_knowledge`: the bundled discipline/mechanism KB.
 *
 * Eight curated entries (snapshot 2026-10-28): encoding, update/merge gates,
 * 口上 naming, project structure, main flow, OBJ/QoL, version-up migration,
 * EraBasic syntax directives. This is a **selected subset**, not the full docs;
 * syntax and API signatures belong to `era_reference`.
 *
 * @module dsh-era-harness/tools/knowledge
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { KNOWLEDGE_ENTRIES, KNOWLEDGE_SNAPSHOT_AT } from '../domain/knowledge/data/index.ts'
import {
  findKnowledge,
  formatKnowledgeEntry,
  formatKnowledgeHits,
  listKnowledgeSummaries,
  searchKnowledge,
} from '../domain/knowledge/query.ts'

/** Guard against a model echoing a very large query into the output. */
const MAX_LOOKUP_CHARS = 200

/**
 * Render the KB catalog (always small: eight entries).
 * @returns markdown listing every entry id, title and summary.
 */
export function formatKnowledgeCatalog(): string {
  const rows = listKnowledgeSummaries(KNOWLEDGE_ENTRIES)
    .map(row => `- **${row.title}**（\`${row.id}\`，${row.domain}）——${row.summary}`)
  return [
    `内嵌知识库：${KNOWLEDGE_ENTRIES.length} 条精选（快照 ${KNOWLEDGE_SNAPSHOT_AT}），不是全量文档。`,
    '语法/预处理器/API 签名请用 era_reference。',
    '',
    ...rows,
    '',
    '用法：era_knowledge(id) 取完整条目；era_search_knowledge(query) 按关键词检索。',
  ].join('\n')
}

/**
 * Register both knowledge tools on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param _config - resolved plugin configuration (unused; kept for symmetry).
 */
export function registerKnowledgeTools(ctx: Context, _config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_knowledge',
    description:
      '按 id 取一条纪律/机制知识的完整内容：铁律、反模式（症状→根因→修法）与完整说明。'
      + '内置 8 条精选（编码纪律、更新合并、口上结构、工程结构、主流程、OBJ/QoL、版本迁移、语法指令）。'
      + '这是精选子集，不是全量文档；语法与 API 签名请用 era_reference。'
      + '涉及文件编码、更新合并、口上命名、变量槽位、指令时序的问题先查这里。',
    parameters: {
      id: { type: 'string', required: true, description: '条目 id，如 interpreter-encoding-discipline；省略可先看目录' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          found: { type: 'boolean' },
          id: { type: 'string' },
          title: { type: 'string' },
          snapshotAt: { type: 'string' },
          markdown: { type: 'string' },
          available: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.found === true
          ? `${value.markdown ?? ''}\n\n— 快照 ${value.snapshotAt ?? ''}`
          : `${value.markdown ?? ''}`,
      }],
    },
    async execute(args) {
      const id = args.id.trim()
      if (id.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`id: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      const entry = findKnowledge(KNOWLEDGE_ENTRIES, id)
      if (entry === undefined) {
        return {
          found: false,
          id,
          title: '',
          snapshotAt: KNOWLEDGE_SNAPSHOT_AT,
          markdown: `知识库没有 id 为 ${id} 的条目。\n\n${formatKnowledgeCatalog()}`,
          available: KNOWLEDGE_ENTRIES.map(item => item.id),
        }
      }
      return {
        found: true,
        id: entry.id,
        title: entry.title,
        snapshotAt: entry.source.snapshotAt,
        markdown: formatKnowledgeEntry(entry),
        available: [],
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_search_knowledge',
    description:
      '在内嵌纪律/机制知识（id / 标题 / tags / 摘要 / 正文）里关键词检索，返回命中条目与摘要，'
      + '完全离线。只有 8 条精选，不是全量文档；语法/预处理器/API 签名请用 era_search_reference。'
      + '省略 query 时返回全部条目的目录。检索只给概要，取完整内容用 era_knowledge。',
    parameters: {
      query: { type: 'string', description: '关键词，如 乱码、BOM、更新、口上、变量槽位；省略则看目录' },
      limit: { type: 'number', description: '返回条数 1-8，默认 8' },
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
        return { query: '', count: 0, catalog: true, markdown: formatKnowledgeCatalog() }
      }
      if (query.length > MAX_LOOKUP_CHARS) {
        throw new ToolArgsError([`query: must be at most ${MAX_LOOKUP_CHARS} characters`])
      }
      const requested = args.limit ?? 8
      if (!Number.isFinite(requested) || requested <= 0) {
        throw new ToolArgsError(['limit: must be a positive number between 1 and 8'])
      }
      const limit = Math.min(KNOWLEDGE_ENTRIES.length, Math.floor(requested))
      const hits = searchKnowledge(KNOWLEDGE_ENTRIES, query, limit)
      return {
        query,
        count: hits.length,
        catalog: false,
        markdown: formatKnowledgeHits(hits, query),
      }
    },
  }))
}
