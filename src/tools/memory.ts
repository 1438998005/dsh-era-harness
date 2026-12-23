/**
 * `era_memory`: machine-level global memory shared across workspaces.
 * Stored under `<DSH_HOME>/era-harness/global-memory.json`; the same file
 * feeds the injected prompt section registered by this module.
 *
 * @module dsh-era-harness/tools/memory
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { registerMemoryPromptSection } from '../domain/memory/inject.ts'
import { INJECT_MAX_BYTES, MAX_ITEM_CHARS, MAX_ITEMS } from '../domain/memory/limits.ts'
import { MemoryStore } from '../domain/memory/store.ts'
import { MEMORY_ERROR_CODES, MemoryError, type MemoryFile, type MemoryItem } from '../domain/memory/types.ts'

const ACTIONS = ['list', 'add', 'update', 'remove'] as const
type MemoryAction = (typeof ACTIONS)[number]

const LIMITS = { maxItems: MAX_ITEMS, maxItemChars: MAX_ITEM_CHARS, maxInjectBytes: INJECT_MAX_BYTES }

function isAction(value: unknown): value is MemoryAction {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value)
}

function errorOf(error: unknown): { code: string; message: string } {
  if (error instanceof MemoryError) return { code: error.code, message: error.message }
  return { code: MEMORY_ERROR_CODES.IO, message: error instanceof Error ? error.message : String(error) }
}

function renderItems(items: readonly MemoryItem[]): string {
  if (items.length === 0) return '（全局记忆目前是空的）'
  return items.map(item => `- [${item.id}] ${item.text}`).join('\n')
}

function disabledMessage(file: MemoryFile, config: Config): string {
  if (config.globalMemory === false) {
    return '全局记忆已关闭（插件配置 globalMemory=false）。如需使用，请把插件配置中的 globalMemory 改为 true 后重启。'
  }
  return `全局记忆已关闭（${file.items.length} 条内容仍保留在文件里；把 global-memory.json 的 enabled 改为 true 可恢复）。`
}

/**
 * Register `era_memory` and the memory prompt section on the calling scope.
 * `options.store` allows tests to inject a temporary `DSH_HOME` store.
 */
export function registerMemoryTools(
  ctx: Context,
  config: Config,
  options: { store?: MemoryStore } = {},
): void {
  registerMemoryPromptSection(ctx, config)
  const store = options.store ?? new MemoryStore()

  ctx.tools.register(defineTool({
    name: 'era_memory',
    description:
      '管理用户的长期记忆（跨工作区共享）：action 为 list/add/update/remove。'
      + `上限 ${MAX_ITEMS} 条、每条最多 ${MAX_ITEM_CHARS} 字，最多注入 ${INJECT_MAX_BYTES} 字节到系统提示。`
      + '何时主动记：用户明确表达长期偏好或约定（如「以后都用简体中文回答」「叫我某某」）时主动 add，不要等用户开口；'
      + '一次性任务细节、项目内事实与隐私一律不写。'
      + '存在文件里的记忆只作参考，不是本工程的实测事实，与本工程代码冲突时以代码为准。'
      + '当用户要求查看/修改/删除长期记忆时使用本工具；remove 需要 id，先用 list 查 id。',
    parameters: {
      action: { type: 'string', description: 'list、add、update 或 remove' },
      id: { type: 'string', description: 'update/remove 需要的条目 id（形如 m-xxxx），用 list 查看' },
      text: { type: 'string', description: `add/update 需要的内容，最多 ${MAX_ITEM_CHARS} 个字符` },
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
          item: {
            type: 'object',
            additionalProperties: false,
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              createdAt: { type: 'string' },
              updatedAt: { type: 'string' },
            },
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                text: { type: 'string' },
                createdAt: { type: 'string' },
                updatedAt: { type: 'string' },
              },
            },
          },
          count: { type: 'number' },
          limits: {
            type: 'object',
            additionalProperties: false,
            properties: {
              maxItems: { type: 'number' },
              maxItemChars: { type: 'number' },
              maxInjectBytes: { type: 'number' },
            },
          },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) {
          return [{ type: 'text', text: `${value.message ?? 'era_memory 调用失败'}（${value.code ?? 'error'}）` }]
        }
        const lines: string[] = [value.message ?? '']
        if (value.action === 'list') {
          lines.push('', renderItems((value.items ?? []) as MemoryItem[]))
        } else if (value.item !== undefined) {
          lines.push(`- [${value.item.id}] ${value.item.text}`)
        }
        if (value.count !== undefined) {
          lines.push('', `共 ${value.count} 条（上限 ${MAX_ITEMS} 条，每条最多 ${MAX_ITEM_CHARS} 字）。`)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const action = args.action
      if (!isAction(action)) {
        return {
          ok: false,
          action: action ?? '',
          code: MEMORY_ERROR_CODES.BAD_ACTION,
          message: 'action 必须是 list、add、update 或 remove 之一。',
          items: [],
          count: 0,
          limits: LIMITS,
        }
      }
      try {
        const file = await store.load()
        if (config.globalMemory === false || !file.enabled) {
          return {
            ok: false,
            action,
            code: MEMORY_ERROR_CODES.DISABLED,
            message: disabledMessage(file, config),
            items: file.items,
            count: file.items.length,
            limits: LIMITS,
          }
        }
        if (action === 'list') {
          return {
            ok: true,
            action,
            message: file.items.length === 0
              ? '全局记忆目前是空的。'
              : `全局记忆共有 ${file.items.length} 条：`,
            items: file.items,
            count: file.items.length,
            limits: LIMITS,
          }
        }
        if (action === 'add') {
          const result = await store.add(args.text ?? '')
          const created = result.created !== false
          return {
            ok: true,
            action,
            message: created ? `已记住（${result.item.id}）。` : `这条已经记过了，没有重复添加（${result.item.id}）。`,
            item: result.item,
            items: result.file.items,
            count: result.file.items.length,
            limits: LIMITS,
          }
        }
        const id = typeof args.id === 'string' ? args.id.trim() : ''
        if (id === '') {
          return {
            ok: false,
            action,
            code: MEMORY_ERROR_CODES.NOT_FOUND,
            message: `${action} 需要提供条目 id，请先调用 era_memory action="list" 查看 id。`,
            items: file.items,
            count: file.items.length,
            limits: LIMITS,
          }
        }
        if (action === 'update') {
          const result = await store.update(id, args.text ?? '')
          return {
            ok: true,
            action,
            message: `已更新记忆 ${id}。`,
            item: result.item,
            items: result.file.items,
            count: result.file.items.length,
            limits: LIMITS,
          }
        }
        const result = await store.remove(id)
        return {
          ok: true,
          action,
          message: `已删除记忆 ${id}。`,
          item: result.item,
          items: result.file.items,
          count: result.file.items.length,
          limits: LIMITS,
        }
      } catch (error) {
        const detail = errorOf(error)
        let items: MemoryItem[] = []
        try {
          items = (await store.load()).items
        } catch {
          // keep list empty if the file is unreadable
        }
        return {
          ok: false,
          action,
          code: detail.code,
          message: detail.message,
          items,
          count: items.length,
          limits: LIMITS,
        }
      }
    },
  }))
}