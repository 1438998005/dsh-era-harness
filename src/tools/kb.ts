/**
 * Workspace-scoped knowledge-base tools: `era_kb_list`, `era_kb_read` and
 * `era_kb_scaffold`. The scaffold is the only writer; list/read are read-only.
 * The index prompt section is registered alongside the tools.
 *
 * @module dsh-era-harness/tools/kb
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { isAbsolute, resolve } from 'node:path'
import type { Config } from '../config.ts'
import { registerKbPromptSection } from '../domain/kb/inject.ts'
import { normalizeWorkspaceArg } from '../domain/kb/paths.ts'
import { listKbs, readKb, scaffoldKb } from '../domain/kb/store.ts'
import { KB_ERROR_CODES, KbError, type KbListItem } from '../domain/kb/types.ts'

function errorOf(error: unknown): { code: string; message: string } {
  if (error instanceof KbError) return { code: error.code, message: error.message }
  return { code: KB_ERROR_CODES.IO, message: error instanceof Error ? error.message : String(error) }
}

/**
 * Resolve the workspace root for a tool call: explicit argument (validated),
 * then the session cwd, then the configured gameRoot.
 */
export function resolveKbWorkspace(
  exec: Readonly<ToolExecution>,
  explicitArg: string | undefined,
  config: Config,
): string {
  const explicit = normalizeWorkspaceArg(explicitArg)
  if (explicit !== undefined) return explicit
  const cwd = exec.agent?.session?.header?.cwd
  if (typeof cwd === 'string' && cwd.trim() !== '' && isAbsolute(cwd)) return resolve(cwd)
  const configured = config.gameRoot?.trim() ?? ''
  if (configured !== '' && isAbsolute(configured)) return resolve(configured)
  throw new KbError(
    KB_ERROR_CODES.NO_WORKSPACE,
    '无法确定工作区根目录：请打开一个带工作目录的会话，或在插件配置里填写 gameRoot，或显式传入绝对路径 workspaceRoot。',
  )
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const rounded = Math.floor(value)
  return rounded >= 1 ? rounded : undefined
}

function renderItems(items: readonly KbListItem[]): string {
  if (items.length === 0) return '当前工作区还没有专属知识库。可以先调用 era_kb_scaffold 创建骨架。'
  return items.map((item) => {
    if (item.error !== undefined) return `- ${item.name}（${item.slug}）——已损坏：${item.error}`
    const state = item.enabled ? '已启用' : '已停用（不注入）'
    const shards = item.shards.length === 0 ? '无分片' : `分片：${item.shards.join('、')}`
    return `- ${item.name}（${item.slug}）· ${state} · 索引 ${item.indexBytes} 字节 · ${shards}`
  }).join('\n')
}

/**
 * Register `era_kb_list`, `era_kb_read`, `era_kb_scaffold` and the KB prompt section.
 */
export function registerKbTools(ctx: Context, config: Config): void {
  registerKbPromptSection(ctx, config)

  ctx.tools.register(defineTool({
    name: 'era_kb_list',
    description:
      '列出当前工作区的专属知识库（.era-harness/knowledge/<slug>）：名称、slug、启用状态、分片清单、索引大小、游戏版本。'
      + '只读；损坏的库会带 error 字段而不是让调用失败。',
    parameters: {
      workspaceRoot: { type: 'string', description: '可选：工作区根目录绝对路径；省略则用会话工作区或配置的 gameRoot' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          workspaceRoot: { type: 'string' },
          kbRoot: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                slug: { type: 'string' },
                name: { type: 'string' },
                enabled: { type: 'boolean' },
                shards: { type: 'array', items: { type: 'string' } },
                updatedAt: { type: 'string' },
                gameVersion: { type: 'string' },
                indexBytes: { type: 'number' },
                error: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_kb_list 调用失败'}（${value.code ?? 'error'}）` }]
        const items = (value.items ?? []) as KbListItem[]
        const root = value.kbRoot !== undefined ? `\n目录：${value.kbRoot}` : ''
        return [{ type: 'text', text: `${value.message ?? ''}${root}\n\n${renderItems(items)}` }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = resolveKbWorkspace(exec, args.workspaceRoot, config)
        const { kbRoot, items } = await listKbs(workspaceRoot)
        return {
          ok: true,
          action: 'list',
          message: items.length === 0
            ? '当前工作区还没有专属知识库。'
            : `工作区共有 ${items.length} 个专属知识库：`,
          workspaceRoot,
          kbRoot,
          items,
        }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: 'list', code: detail.code, message: detail.message, items: [] }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_kb_read',
    description:
      '读取当前工作区某个专属知识库的索引（默认）或指定分片文件，可按行分段。只读、不写盘。'
      + '读文件前先用 era_kb_list 找 slug。索引是参考不是铁律，与代码冲突时以代码为准。',
    parameters: {
      slug: { type: 'string', description: '知识库 slug（目录名），例如 kb-202612231800-ab12' },
      name: { type: 'string', description: '知识库中文名（与 slug 二选一；slug 优先）' },
      file: { type: 'string', description: '可选：分片文件名（同目录下的单个 .md，例如 functions.md）；省略读索引' },
      startLine: { type: 'number', description: '可选：起始行号，从 1 开始，默认 1' },
      lineCount: { type: 'number', description: '可选：读取行数，默认 400，最多 2000' },
      maxBytes: { type: 'number', description: '可选：文件字节上限，默认 262144' },
      workspaceRoot: { type: 'string', description: '可选：工作区根目录绝对路径；省略则用会话工作区或配置的 gameRoot' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          workspaceRoot: { type: 'string' },
          slug: { type: 'string' },
          name: { type: 'string' },
          file: { type: 'string' },
          text: { type: 'string' },
          startLine: { type: 'number' },
          totalLines: { type: 'number' },
          returnedLines: { type: 'number' },
          truncated: { type: 'boolean' },
          bytes: { type: 'number' },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_kb_read 调用失败'}（${value.code ?? 'error'}）` }]
        const range = value.totalLines !== undefined
          ? `（第 ${value.startLine ?? 1} 行起，共 ${value.returnedLines ?? 0} / ${value.totalLines} 行${value.truncated === true ? '，后面还有' : ''}）`
          : ''
        return [{
          type: 'text',
          text: `# ${value.name ?? ''}（${value.slug ?? ''}）· ${value.file ?? ''}${range}\n\n${value.text ?? ''}`,
        }]
      },
    },
    async execute(args, exec) {
      const identifier = (args.slug ?? '').trim() !== '' ? (args.slug ?? '').trim() : (args.name ?? '').trim()
      try {
        const workspaceRoot = resolveKbWorkspace(exec, args.workspaceRoot, config)
        if (identifier === '') {
          return {
            ok: false,
            action: 'read',
            code: KB_ERROR_CODES.NOT_FOUND,
            message: '需要提供 slug 或 name。可先调用 era_kb_list 查看已有知识库。',
          }
        }
        const startLine = positiveInt(args.startLine)
        const lineCount = positiveInt(args.lineCount)
        const maxBytes = positiveInt(args.maxBytes)
        const options: { file?: string; startLine?: number; lineCount?: number; maxBytes?: number } = {}
        if (args.file !== undefined) options.file = args.file
        if (startLine !== undefined) options.startLine = startLine
        if (lineCount !== undefined) options.lineCount = lineCount
        if (maxBytes !== undefined) options.maxBytes = maxBytes
        const result = await readKb(workspaceRoot, identifier, options)
        return {
          ok: true,
          action: 'read',
          message: '',
          workspaceRoot,
          slug: result.slug,
          name: result.name,
          file: result.file,
          text: result.text,
          startLine: result.startLine,
          totalLines: result.totalLines,
          returnedLines: result.returnedLines,
          truncated: result.truncated,
          bytes: result.bytes,
        }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: 'read', code: detail.code, message: detail.message }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_kb_scaffold',
    description:
      '在当前工作区的 .era-harness/knowledge/<slug>/ 新建一个空专属知识库骨架（kb.json + index.md）。'
      + '不会覆盖已有目录；写盘前需要用户审批（权限全开除外）。建完后由你继续读工程整理 index.md 与分片，每条注明出处。',
    parameters: {
      name: { type: 'string', description: '知识库名称（中文可），例如「eraTW 函数速查」' },
      slug: { type: 'string', description: '可选：目录名，匹配 ^[a-z0-9][a-z0-9_-]{0,63}$；省略自动生成 kb-YYYYMMDDHHmm-xxxx' },
      gameVersion: { type: 'string', description: '可选：当前游戏版本（如 DIM.ERH 里的 NOW_VERSION）' },
      workspaceRoot: { type: 'string', description: '可选：工作区根目录绝对路径；省略则用会话工作区或配置的 gameRoot' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          workspaceRoot: { type: 'string' },
          slug: { type: 'string' },
          name: { type: 'string' },
          dir: { type: 'string' },
          files: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_kb_scaffold 调用失败'}（${value.code ?? 'error'}）` }]
        return [{
          type: 'text',
          text: `${value.message ?? '已创建知识库骨架。'}\n目录：${value.dir ?? ''}\n文件：${(value.files ?? []).join('、')}\n`
            + '下一步：读工作区代码，把结论写进 index.md（每条带 相对路径:行号），细节写进同目录分片 .md 并在 kb.json 的 shards 登记。',
        }]
      },
    },
    async execute(args, exec) {
      try {
        const workspaceRoot = resolveKbWorkspace(exec, args.workspaceRoot, config)
        const result = await scaffoldKb(workspaceRoot, {
          name: args.name ?? '',
          ...(args.slug !== undefined ? { slug: args.slug } : {}),
          ...(args.gameVersion !== undefined ? { gameVersion: args.gameVersion } : {}),
        })
        return {
          ok: true,
          action: 'scaffold',
          message: `已创建专属知识库「${result.manifest.name}」骨架。`,
          workspaceRoot,
          slug: result.slug,
          name: result.manifest.name,
          dir: result.dir,
          files: result.files,
        }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: 'scaffold', code: detail.code, message: detail.message }
      }
    },
  }))
}