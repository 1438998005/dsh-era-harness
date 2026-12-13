/**
 * Model-facing era tools.
 * @module dsh-era-harness/tools
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from './config.ts'
import { countLines } from './domain/encoding.ts'
import { ERA_ERROR_CODES, EraFileError, readErbFile, sliceTextLines } from './domain/read-erb.ts'

/** Ceiling used when a line window is requested: read whole, then slice. */
const FULL_READ_BYTES = 32 * 1024 * 1024

/**
 * Refuse a line window built from a byte-truncated read.
 *
 * A window is meaningful only when the line numbering comes from the complete
 * file. Slicing the truncated prefix would silently shift every line after the
 * byte cut, so callers must fail instead of returning a plausible-looking page.
 *
 * @param read - result of the read.
 * @param limit - the byte cap used for the read.
 * @throws EraFileError when the read was truncated.
 */
export function assertWindowFullyRead(read: { path: string; truncated: boolean }, limit: number): void {
  if (!read.truncated) return
  throw new EraFileError(
    `${read.path} is larger than ${limit} bytes; a line window needs the whole file, so this read was refused`,
    ERA_ERROR_CODES.READ_FAILED,
  )
}

/**
 * Register every era tool on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_read_erb',
    description:
      'Read one .erb source file from an eraTW / Emuera project. '
      + 'Detects CP932, UTF-8 and UTF-16 by BOM and byte validity, so Shift_JIS dialogue is not mojibake. '
      + 'Returns the decoded text plus the encoding facts a later write needs. '
      + 'For large files pass startLine/lineCount to page through it instead of pulling the whole file into context.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path to the .erb file' },
      maxBytes: { type: 'number', description: 'Byte cap for a whole-file read; defaults to the configured limit' },
      startLine: { type: 'number', description: '1-based first line of a window; omit for the whole file' },
      lineCount: { type: 'number', description: 'How many lines the window holds; default to the end of file' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          encoding: { type: 'string' },
          bom: { type: 'boolean' },
          bytes: { type: 'number' },
          truncated: { type: 'boolean' },
          lines: { type: 'number' },
          totalLines: { type: 'number' },
          startLine: { type: 'number' },
          endLine: { type: 'number' },
          text: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const startLine = value.startLine ?? 0
        const endLine = value.endLine ?? 0
        const totalLines = value.totalLines ?? 0
        const windowed = startLine > 1 || (totalLines > 0 && endLine < totalLines)
        const counted = windowed
          ? `lines ${startLine}-${endLine} of ${totalLines}`
          : `${value.lines} lines`
        return [{
          type: 'text',
          text: [
            `${value.path} — ${value.encoding}${value.bom ? ' (BOM)' : ''}, ${value.bytes} bytes, ${counted}`
              + (value.truncated ? ', TRUNCATED' : ''),
            '',
            value.text,
          ].join('\n'),
        }]
      },
    },
    async execute(args, exec) {
      const windowed = args.startLine !== undefined || args.lineCount !== undefined
      if (windowed) {
        const startLine = args.startLine ?? 1
        if (!Number.isFinite(startLine) || startLine < 1) {
          throw new ToolArgsError(['startLine: must be 1 or greater'])
        }
        if (args.lineCount !== undefined && (!Number.isFinite(args.lineCount) || args.lineCount < 1)) {
          throw new ToolArgsError(['lineCount: must be 1 or greater'])
        }
      }

      const cap = args.maxBytes ?? config.maxBytes
      if (!Number.isFinite(cap) || cap <= 0) {
        throw new ToolArgsError(['maxBytes: must be a positive number'])
      }

      // A window must see the whole file first: slicing a byte-truncated text would
      // silently shift every line number after the cut.
      const readCap = windowed
        ? Math.max(FULL_READ_BYTES, Math.max(1, Math.floor(cap)))
        : Math.max(1, Math.floor(cap))
      const result = await readErbFile(args.path, {
        maxBytes: readCap,
        ...(exec.signal ? { signal: exec.signal } : {}),
      })
      if (windowed) assertWindowFullyRead(result, readCap)
      const window = sliceTextLines(result.text, args.startLine ?? 1, args.lineCount)
      return {
        path: result.path,
        encoding: result.encoding,
        bom: result.bom,
        bytes: result.bytes,
        truncated: result.truncated,
        lines: window.totalLines === 0 ? 0 : countLines(window.text),
        totalLines: window.totalLines,
        startLine: window.startLine,
        endLine: window.endLine,
        text: window.text,
      }
    },
  }))
}
