/**
 * `era_list_backups` and `era_undo_edit`: inspect and restore the byte-level
 * backups written by `era_edit_erb`.
 *
 * Restore is raw-bytes, not decode/re-encode: a CP932 file must come back with
 * exactly the bytes it had, including BOM and line endings. The current file is
 * backed up before the restore, so an undo can itself be undone.
 *
 * @module dsh-era-harness/tools/undo
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { classifyEraPath, effectiveGameRoot } from '../domain/identity.ts'
import { EraFileError } from '../domain/read-erb.ts'
import { listBackups, readWriteLog, restoreErbBackup, writeLogPath } from '../domain/write-erb.ts'
import type { BackupEntry } from '../domain/write-erb.ts'

/** Default number of backups shown. */
const DEFAULT_LIMIT = 5
/** Upper bound for `limit`. */
const MAX_LIMIT = 10

/** One backup as rendered to the model. */
export function formatBackupEntry(entry: BackupEntry): string {
  return `${entry.modifiedAt} | ${entry.bytes} bytes | ${entry.path}`
}

/**
 * Render one audit-log row for the model.
 * @param row - one write-log entry.
 * @returns compact text.
 */
export function formatWriteLogRow(row: { at: string; outcome: string; backup: string; bytes: number; sha256: string }): string {
  const backup = row.backup === '' ? '(new file)' : row.backup
  return `${row.at} | ${row.outcome} | ${row.bytes} bytes | sha256 ${row.sha256.slice(0, 12)}… | ${backup}`
}

/**
 * Register the backup listing and restore tools.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerUndoTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_list_backups',
    description:
      'List the byte-level backups of one .erb file, newest first, plus the recent audit-log rows '
      + 'of writes and restores for that file. Use the returned path with era_undo_edit. Backups live '
      + 'outside the project tree and are capped at five per file; the audit log keeps a bounded '
      + 'history at ' + '%LOCALAPPDATA%\\dsh-era-harness\\backups\\write-log.tsv.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path to the .erb file' },
      limit: { type: 'number', description: 'How many entries to show, 1-10, default 5' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          count: { type: 'number' },
          backups: { type: 'array', items: { type: 'string' } },
          writeLog: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => {
        const backups = value.backups ?? []
        const count = value.count ?? backups.length
        const lines = [`${value.path ?? ''} — ${count} backup(s), newest first`]
        if (backups.length === 0) lines.push('(no backups: this file has not been written through era_edit_erb yet)')
        else lines.push(...backups)
        const writeLog = value.writeLog ?? []
        if (writeLog.length > 0) {
          lines.push('', `recent writes/restores (audit log ${writeLogPath()}):`)
          lines.push(...writeLog)
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      if (!args.path.toLowerCase().endsWith('.erb')) {
        throw new EraFileError(`Not an ERB file: ${args.path}`, 'ERA_NOT_ERB')
      }
      const limit = args.limit ?? DEFAULT_LIMIT
      if (!Number.isFinite(limit) || limit < 1 || limit > MAX_LIMIT) {
        throw new ToolArgsError([`limit: must be between 1 and ${MAX_LIMIT}`])
      }
      const entries = await listBackups(args.path)
      const shown = entries.slice(0, Math.floor(limit))
      const logRows = await readWriteLog(args.path, {}, Math.floor(limit))
      return {
        path: args.path,
        count: entries.length,
        backups: shown.map(formatBackupEntry),
        writeLog: logRows.map(formatWriteLogRow),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_undo_edit',
    description:
      'Restore one .erb file from a byte-level backup. Without backupPath it restores the newest '
      + 'backup. The current file is backed up first, so the undo can be undone. Bytes are restored '
      + 'verbatim (CP932/BOM line endings preserved).',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path to the .erb file' },
      backupPath: { type: 'string', description: 'Backup path from era_list_backups; default newest' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          restoredFrom: { type: 'string' },
          backupOfCurrent: { type: 'json' },
          bytes: { type: 'number' },
          sha256: { type: 'string' },
          verified: { type: 'boolean' },
          identity: { type: 'string' },
          scope: { type: 'string' },
          approval: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const lines = [
          `restored ${value.path} from ${value.restoredFrom}`,
          `bytes: ${value.bytes}`,
        ]
        lines.push(value.backupOfCurrent === null || value.backupOfCurrent === undefined
          ? 'current file did not exist before restore; no safety backup was needed'
          : `safety backup of the pre-restore file: ${String(value.backupOfCurrent)}`)
        if (value.verified === true && value.sha256 !== undefined) {
          lines.push(`verified: sha256 ${value.sha256.slice(0, 12)}… (read back from disk)`)
        }
        lines.push('', `identity: ${value.identity ?? ''} → ${value.scope ?? ''}`)
        if (value.approval === 'satisfied-before-write') {
          lines.push('approval: satisfied before this body ran (cross-identity or approval policy was in effect)')
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      if (!args.path.toLowerCase().endsWith('.erb')) {
        throw new EraFileError(`Not an ERB file: ${args.path}`, 'ERA_NOT_ERB')
      }
      let backupPath = args.backupPath
      if (backupPath === undefined || backupPath === '') {
        const entries = await listBackups(args.path)
        const latest = entries[0]
        if (latest === undefined) {
          throw new EraFileError(`No backup found for ${args.path}`, 'ERA_BACKUP_INVALID')
        }
        backupPath = latest.path
      }
      const outcome = await restoreErbBackup(
        args.path,
        backupPath,
        exec.signal ? { signal: exec.signal } : {},
      )
      const root = effectiveGameRoot(config.gameRoot, args.path)
      const scope = classifyEraPath(root, args.path, config.personaRoots)
      const crossScope =
        (config.identity === 'self' && scope === 'persona')
        || (config.identity === 'persona' && scope === 'self')
      return {
        path: args.path,
        restoredFrom: outcome.restoredFrom,
        backupOfCurrent: outcome.backupOfCurrent,
        bytes: outcome.bytes,
        sha256: outcome.sha256,
        verified: outcome.verified,
        identity: config.identity,
        scope,
        approval: crossScope || config.requireWriteApproval ? 'satisfied-before-write' : 'not-required',
      }
    },
  }))
}
