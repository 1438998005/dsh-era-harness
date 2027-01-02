/**
 * Writing ERB text back to disk without changing its encoding.
 *
 * Two guarantees, both measured rather than assumed:
 * 1. **Encoding and BOM survive.** Text is re-encoded with the encoding detected
 *    on read, so a CP932 file stays CP932 and a BOM file keeps exactly one BOM.
 * 2. **There is always a way back.** The previous bytes are copied to a backup
 *    directory (outside the project, so the tree stays clean) before the write.
 *
 * The write itself goes to a sibling temp file and is then renamed over the
 * target, so a crash mid-write cannot leave a half-written ERB.
 *
 * @module dsh-era-harness/domain/write-erb
 */

import { createHash, randomBytes } from 'node:crypto'
import { appendFile, copyFile, lstat, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ErbEncoding } from './encoding.ts'
import { encodeAs, encodeCp932, ERA_WRITE_ERROR_CODES } from './encode.ts'
import { isInsideRoot } from './path.ts'
import { EraFileError } from './read-erb.ts'

/** How many backups per file are kept. */
const MAX_BACKUPS_PER_FILE = 5

/** Name of the audit log inside the backup root; one row per successful write or restore. */
const WRITE_LOG_NAME = 'write-log.tsv'
/** When the audit log grows past this many rows it is halved before the next append. */
const WRITE_LOG_TRIM_AT = 2000
/** Rows kept after a trim. */
const WRITE_LOG_TRIM_KEEP = 1000

/** Write the temp file and force its bytes to disk before rename. */
async function writeTempFileSync(temp: string, bytes: Uint8Array, signal?: AbortSignal): Promise<void> {
  const handle = await open(temp, 'w')
  try {
    await handle.writeFile(bytes, signal ? { signal } : {})
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** Result of one write. */
export interface WriteOutcome {
  /** Absolute backup path, or null when the target did not exist or did not change. */
  backupPath: string | null
  /** Bytes on disk after the write. */
  bytes: number
  /** True when the file already held exactly these bytes and was left alone. */
  unchanged: boolean
  /** SHA-256 of the bytes now on disk (verified by read-back). */
  sha256: string
  /** True when the bytes on disk were read back and matched what was written. */
  verified: boolean
}

/** Options for {@link writeErbText}. */
export interface WriteOptions {
  /** Root for backups; defaults to `%LOCALAPPDATA%\dsh-era-harness\backups`. */
  backupRoot?: string
  /** Caller cancellation. */
  signal?: AbortSignal
  /**
   * SHA-256 of the source bytes the caller read and planned against. When set,
   * the write is refused if the file changed in the meantime (stale-source
   * guard). Omit for callers that intentionally replace a file wholesale.
   */
  expectedSha256?: string
}

/** One backup file on disk. */
export interface BackupEntry {
  /** Absolute path. */
  path: string
  /** File name, whose prefix is the sortable timestamp. */
  fileName: string
  /** Byte size. */
  bytes: number
  /** Backup creation time in ISO form, parsed from the file name. */
  modifiedAt: string
}

/** Result of restoring one backup. */
export interface RestoreOutcome {
  /** Backup that was read. */
  restoredFrom: string
  /** Backup taken of the current file before restoring, or null if it did not exist. */
  backupOfCurrent: string | null
  /** Bytes written to the target. */
  bytes: number
  /** SHA-256 of the restored bytes (verified by read-back). */
  sha256: string
  /** True when the bytes on disk were read back and matched the backup. */
  verified: boolean
}

/**
 * Reject a target that is not a regular file. A symlink is especially
 * dangerous here: the read followed it, but rename would replace the link
 * itself, silently leaving the real target unchanged. Treat a missing target as
 * valid creation.
 *
 * @param target - file about to be written.
 * @throws EraFileError with `ERA_WRITE_FAILED` for a link or non-file.
 */
async function assertRegularTarget(target: string): Promise<void> {
  try {
    const info = await lstat(target)
    if (info.isSymbolicLink()) {
      throw new EraFileError(
        `Refusing to write through a symbolic link: ${target}; edit the real target instead`,
        'ERA_WRITE_FAILED',
      )
    }
    if (!info.isFile()) {
      throw new EraFileError(`Target is not a regular file: ${target}`, 'ERA_WRITE_FAILED')
    }
  } catch (error) {
    if (error instanceof EraFileError) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return
    throw new EraFileError(`Cannot inspect ${target}: ${String(code ?? error)}`, 'ERA_WRITE_FAILED', { cause: error })
  }
}

/** Lower-case hex SHA-256 of one byte buffer. */
function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Split decoded text into line chunks that keep their own terminators.
 * @param text - decoded text.
 * @returns chunks covering the whole text.
 */
function splitTextChunks(text: string): string[] {
  const chunks: string[] = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x0a) {
      chunks.push(text.slice(start, index + 1))
      start = index + 1
    } else if (code === 0x0d) {
      if (text.charCodeAt(index + 1) === 0x0a) index += 1
      chunks.push(text.slice(start, index + 1))
      start = index + 1
    }
  }
  if (start < text.length) chunks.push(text.slice(start))
  return chunks
}

/**
 * Split raw CP932 bytes into line chunks. In Shift_JIS a 0x0A / 0x0D byte can
 * never be a lead or trail byte, so splitting raw bytes on line breaks is safe
 * and yields exactly the chunks the decoded text has.
 * @param bytes - raw file bytes.
 * @returns byte chunks covering the whole buffer.
 */
function splitByteChunks(bytes: Buffer): Buffer[] {
  const chunks: Buffer[] = []
  let start = 0
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index]
    if (byte === 0x0a) {
      chunks.push(bytes.subarray(start, index + 1))
      start = index + 1
    } else if (byte === 0x0d) {
      if (bytes[index + 1] === 0x0a) index += 1
      chunks.push(bytes.subarray(start, index + 1))
      start = index + 1
    }
  }
  if (start < bytes.length) chunks.push(bytes.subarray(start))
  return chunks
}

/**
 * Rebuild a CP932 file from its original raw bytes, encoding only the lines
 * that actually changed.
 *
 * CP932 has duplicate byte mappings (e.g. `≒` is both 81E0 and 8790). A full
 * decode -> encode round trip maps every occurrence to one canonical form and
 * silently rewrites untouched lines. Splitting on line breaks lets unchanged
 * lines keep their exact original bytes, including NEC/IBM duplicate forms.
 *
 * @param original - current raw bytes of the file.
 * @param oldText - decoded current text.
 * @param newText - desired text.
 * @returns the rebuilt bytes, or undefined when the line layout cannot be
 *   mapped safely (caller must fail closed rather than drift bytes).
 */
export function spliceCp932(original: Buffer, oldText: string, newText: string): Buffer | undefined {
  const oldChunks = splitTextChunks(oldText)
  const newChunks = splitTextChunks(newText)
  const rawChunks = splitByteChunks(original)
  if (rawChunks.length !== oldChunks.length) return undefined
  const decoder = new TextDecoder('shift_jis')
  for (let index = 0; index < rawChunks.length; index += 1) {
    if (decoder.decode(rawChunks[index]!) !== oldChunks[index]) return undefined
  }

  const minLength = Math.min(oldChunks.length, newChunks.length)
  let prefix = 0
  while (prefix < minLength && oldChunks[prefix] === newChunks[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < minLength - prefix
    && oldChunks[oldChunks.length - 1 - suffix] === newChunks[newChunks.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const middleText = newChunks.slice(prefix, newChunks.length - suffix).join('')
  const encoded = encodeCp932(middleText)
  if (encoded.unmapped.length > 0) return undefined

  const parts: Buffer[] = []
  for (let index = 0; index < prefix; index += 1) parts.push(rawChunks[index]!)
  if (encoded.bytes.length > 0) parts.push(encoded.bytes)
  for (let index = oldChunks.length - suffix; index < oldChunks.length; index += 1) parts.push(rawChunks[index]!)
  return Buffer.concat(parts)
}

/**
 * Default backup root: durable, per user, and outside the project tree.
 * @returns the absolute directory.
 */
export function defaultBackupRoot(): string {
  const base = process.env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share')
  return join(base, 'dsh-era-harness', 'backups')
}

/** One audit-log row: what was written, when, and how to trace it. */
export interface WriteLogRow {
  /** ISO timestamp of the write. */
  at: string
  /** `write` for an edit, `restore` for an undo. */
  outcome: 'write' | 'restore'
  /** Absolute target path. */
  target: string
  /** Absolute backup path, or an empty string when the file was new. */
  backup: string
  /** Bytes on disk after the operation. */
  bytes: number
  /** SHA-256 of the bytes verified by read-back. */
  sha256: string
}

/**
 * Absolute path of the audit log, for tools that want to point at it.
 * @param options - optional backup root override.
 * @returns the log file path.
 */
export function writeLogPath(options: Pick<WriteOptions, 'backupRoot'> = {}): string {
  return join(options.backupRoot ?? defaultBackupRoot(), WRITE_LOG_NAME)
}

/**
 * Append one row to the audit log, halving it when it grows past the cap.
 *
 * A logging failure must never fail the write it records, so every error here
 * is swallowed by design — the write itself already succeeded and verified.
 *
 * @param backupRoot - root that also holds the backups.
 * @param row - the row to append.
 */
async function appendWriteLog(backupRoot: string, row: WriteLogRow): Promise<void> {
  try {
    await mkdir(backupRoot, { recursive: true })
    const path = join(backupRoot, WRITE_LOG_NAME)
    const line = `${row.at}\t${row.outcome}\t${row.target}\t${row.backup}\t${String(row.bytes)}\t${row.sha256}\n`
    let existing = ''
    try {
      existing = await readFile(path, 'utf8')
    } catch {
      /* first entry */
    }
    const lines = existing === '' ? [] : existing.split('\n').filter(l => l !== '')
    if (lines.length >= WRITE_LOG_TRIM_AT) {
      lines.splice(0, lines.length - WRITE_LOG_TRIM_KEEP)
    }
    lines.push(line.trimEnd())
    await writeFile(path, `${lines.join('\n')}\n`, 'utf8')
  } catch {
    /* the audit log is best-effort; never fail a verified write over it */
  }
}

/**
 * Read the audit-log rows for one target, newest first.
 *
 * @param target - absolute file path to filter by.
 * @param options - optional backup root override.
 * @param limit - maximum rows (default 5).
 * @returns matching rows, or an empty list when the log is absent or unreadable.
 */
export async function readWriteLog(
  target: string,
  options: Pick<WriteOptions, 'backupRoot'> = {},
  limit = 5,
): Promise<WriteLogRow[]> {
  let text: string
  try {
    text = await readFile(writeLogPath(options), 'utf8')
  } catch {
    return []
  }
  const wanted = resolve(target)
  const rows: WriteLogRow[] = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    const parts = line.split('\t')
    if (parts.length !== 6) continue
    const [at, outcome, targetField, backup, bytes, sha256] = parts
    if (targetField === undefined || resolve(targetField) !== wanted) continue
    if (outcome !== 'write' && outcome !== 'restore') continue
    const size = Number.parseInt(bytes ?? '', 10)
    rows.push({
      at: at ?? '',
      outcome,
      target: targetField,
      backup: backup ?? '',
      bytes: Number.isSafeInteger(size) ? size : 0,
      sha256: sha256 ?? '',
    })
  }
  return rows.reverse().slice(0, Math.max(1, limit))
}

/**
 * Directory holding the backups of one file.
 * @param backupRoot - root for all backups.
 * @param target - absolute file path.
 * @returns the per-file backup directory.
 */
function backupDirFor(backupRoot: string, target: string): string {
  const digest = createHash('sha1').update(resolve(target)).digest('hex').slice(0, 12)
  return join(backupRoot, digest)
}

/**
 * Public view of the per-file backup directory, for listing and restore.
 * @param target - absolute target file.
 * @param options - optional backup root override.
 * @returns the absolute directory.
 */
export function backupDirectoryFor(target: string, options: Pick<WriteOptions, 'backupRoot'> = {}): string {
  return backupDirFor(options.backupRoot ?? defaultBackupRoot(), target)
}

/**
 * Copy the current file to the backup directory and prune old copies.
 * @param target - file about to be overwritten.
 * @param backupRoot - root for all backups.
 * @returns the backup path, or null when there was nothing to back up.
 */
async function backupFile(target: string, backupRoot: string): Promise<string | null> {
  try {
    await stat(target)
  } catch {
    return null
  }
  const dir = backupDirFor(backupRoot, target)
  await mkdir(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  // The random suffix prevents two writes in the same millisecond from
  // overwriting each other's backup (and, on restore, the backup being read).
  const dest = join(dir, `${stamp}-${randomBytes(2).toString('hex')}__${basename(target)}`)
  await copyFile(target, dest)

  const existing = (await readdir(dir)).filter(
    name => name.toLowerCase().endsWith(`__${basename(target).toLowerCase()}`),
  ).sort()
  for (const name of existing.slice(0, Math.max(0, existing.length - MAX_BACKUPS_PER_FILE))) {
    await rm(join(dir, name), { force: true })
  }
  return dest
}

/**
 * Parse the sortable timestamp prefix used in a backup name.
 * @param name - backup file name.
 * @returns ISO text, or the file name when it does not match.
 */
function backupTimestamp(name: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/.exec(name)
  if (match === null) return name
  return `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`
}

/**
 * List the backups of one file, newest first.
 * @param target - absolute target file.
 * @param options - optional backup root override.
 * @returns known backups; missing directories are an empty list.
 */
export async function listBackups(
  target: string,
  options: Pick<WriteOptions, 'backupRoot'> = {},
): Promise<BackupEntry[]> {
  const dir = backupDirectoryFor(target, options)
  const suffix = `__${basename(target).toLowerCase()}`
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const entries: BackupEntry[] = []
  for (const name of names) {
    if (!name.toLowerCase().endsWith(suffix)) continue
    const path = join(dir, name)
    try {
      const info = await stat(path)
      if (!info.isFile()) continue
      entries.push({ path, fileName: name, bytes: info.size, modifiedAt: backupTimestamp(name) })
    } catch {
      // A concurrent prune may remove it between readdir and stat; skip it.
    }
  }
  return entries.sort((left, right) => right.fileName.localeCompare(left.fileName))
}

/**
 * Restore one backup byte-for-byte.
 *
 * The backup is read before the current file is backed up, so restoring the
 * oldest entry cannot lose the very bytes being restored when the backup ring
 * prunes. The current file is backed up first, making an undo itself undoable.
 *
 * @param target - absolute target file.
 * @param backupPath - a backup returned by {@link listBackups}.
 * @param options - backup root and cancellation.
 * @returns restored path, safety backup of the current file, and bytes written.
 * @throws EraFileError with `ERA_BACKUP_INVALID` when the path escapes the
 *   per-file backup directory or is not a regular file.
 */
export async function restoreErbBackup(
  target: string,
  backupPath: string,
  options: WriteOptions = {},
): Promise<RestoreOutcome> {
  const dir = backupDirectoryFor(target, options)
  const source = resolve(backupPath)
  const rel = relative(resolve(dir), source)
  const parentPrefix = process.platform === 'win32' ? '..\\' : '../'
  if (
    rel === ''
    || isAbsolute(rel)
    || rel === '..'
    || rel.startsWith(parentPrefix)
    || !isInsideRoot(dir, source)
  ) {
    throw new EraFileError(`Backup is outside this file's backup directory: ${backupPath}`, 'ERA_BACKUP_INVALID')
  }
  if (!basename(source).toLowerCase().endsWith(`__${basename(target).toLowerCase()}`)) {
    throw new EraFileError(`Backup does not belong to ${basename(target)}: ${backupPath}`, 'ERA_BACKUP_INVALID')
  }
  let info
  try {
    info = await lstat(source)
  } catch (error) {
    throw new EraFileError(`Backup not found: ${backupPath}`, 'ERA_BACKUP_INVALID', { cause: error })
  }
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new EraFileError(`Backup is not a regular file: ${backupPath}`, 'ERA_BACKUP_INVALID')
  }

  const bytes = await readFile(source)
  await assertRegularTarget(target)
  let backupOfCurrent: string | null
  try {
    backupOfCurrent = await backupFile(target, options.backupRoot ?? defaultBackupRoot())
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown'
    throw new EraFileError(`Cannot back up ${target} before restore: ${String(code)}`, 'ERA_WRITE_FAILED', { cause: error })
  }

  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.era-tmp`)
  try {
    await writeTempFileSync(temp, bytes, options.signal)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true })
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown'
    throw new EraFileError(`Cannot restore ${target}: ${String(code)}`, 'ERA_WRITE_FAILED', { cause: error })
  }

  // Read back before declaring success. If the bytes on disk do not match the
  // backup, roll back to the safety copy taken above (or remove a newly
  // created target) so a failed restore never leaves a corrupted file behind.
  let readBack: Buffer | undefined
  try {
    readBack = await readFile(target)
  } catch {
    readBack = undefined
  }
  if (readBack === undefined || !readBack.equals(bytes)) {
    let rolledBack = false
    try {
      if (backupOfCurrent !== null) {
        const original = await readFile(backupOfCurrent)
        const rollbackTemp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.era-rollback`)
        await writeTempFileSync(rollbackTemp, original, options.signal)
        await rename(rollbackTemp, target)
        rolledBack = true
      } else {
        await rm(target, { force: true })
        rolledBack = true
      }
    } catch {
      // Best-effort rollback; the error below still reports the failed verification.
    }
    throw new EraFileError(
      `Read-back verification failed after restoring ${target}`
        + (rolledBack ? '; the previous state was restored' : '; rollback also failed, inspect the file manually'),
      ERA_WRITE_ERROR_CODES.VERIFY_FAILED,
    )
  }

  await appendWriteLog(options.backupRoot ?? defaultBackupRoot(), {
    at: new Date().toISOString(),
    outcome: 'restore',
    target,
    backup: source,
    bytes: bytes.byteLength,
    sha256: sha256Hex(bytes),
  })

  return {
    restoredFrom: source,
    backupOfCurrent,
    bytes: bytes.byteLength,
    sha256: sha256Hex(bytes),
    verified: true,
  }
}

/**
 * Write text to an ERB file, preserving its encoding and BOM.
 * @param target - absolute `.erb` path.
 * @param text - full new text (BOM excluded).
 * @param facts - encoding facts from the read of the same file.
 * @param options - backup root and cancellation.
 * @returns backup path and bytes written.
 * @throws EraFileError with `ERA_WRITE_UNSUPPORTED_ENCODING` / `ERA_WRITE_UNMAPPED_CHAR`.
 */
export async function writeErbText(
  target: string,
  text: string,
  facts: { encoding: ErbEncoding; bom: boolean },
  options: WriteOptions = {},
): Promise<WriteOutcome> {
  let bytes: Buffer
  try {
    bytes = encodeAs(text, facts.encoding, facts.bom)
  } catch (error) {
    const code = (error as Error & { code?: string }).code ?? ERA_WRITE_ERROR_CODES.UNSUPPORTED_ENCODING
    throw new EraFileError((error as Error).message, code, { cause: error })
  }

  await assertRegularTarget(target)

  // Read the current bytes once: they are needed for the unchanged check, the
  // stale-source guard, and CP932 byte-preserving splicing.
  let current: Buffer | undefined
  try {
    current = await readFile(target)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') {
      throw new EraFileError(`Cannot read ${target} before writing: ${String(code ?? error)}`, 'ERA_WRITE_FAILED', { cause: error })
    }
  }

  if (options.expectedSha256 !== undefined) {
    if (current === undefined || sha256Hex(current) !== options.expectedSha256) {
      throw new EraFileError(
        `Source changed since it was read: ${target}; read the file again before editing`,
        ERA_WRITE_ERROR_CODES.STALE_SOURCE,
      )
    }
  }

  if (current !== undefined && current.equals(bytes)) {
    return { backupPath: null, bytes: current.byteLength, unchanged: true, sha256: sha256Hex(current), verified: true }
  }

  // CP932 has duplicate mappings. If the file's existing bytes do not survive a
  // full decode -> encode round trip, preserve untouched lines byte-for-byte by
  // splicing raw line chunks and encoding only the changed middle.
  if (facts.encoding === 'cp932' && current !== undefined) {
    const oldText = new TextDecoder('shift_jis').decode(current)
    let oldRoundTrip: Buffer | undefined
    try {
      oldRoundTrip = encodeAs(oldText, 'cp932', false)
    } catch {
      oldRoundTrip = undefined
    }
    if (oldRoundTrip === undefined || !oldRoundTrip.equals(current)) {
      const spliced = spliceCp932(current, oldText, text)
      if (spliced === undefined) {
        throw new EraFileError(
          `Cannot preserve the original CP932 bytes of untouched lines in ${target}`,
          ERA_WRITE_ERROR_CODES.ENCODING_DRIFT,
        )
      }
      bytes = spliced
      if (current.equals(bytes)) {
        return { backupPath: null, bytes: current.byteLength, unchanged: true, sha256: sha256Hex(current), verified: true }
      }
    }
  }

  let backupPath: string | null
  try {
    backupPath = await backupFile(target, options.backupRoot ?? defaultBackupRoot())
  } catch (error) {
    // No backup, no write: the guarantee is that there is always a way back.
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown'
    throw new EraFileError(`Cannot back up ${target}: ${String(code)}`, 'ERA_WRITE_FAILED', { cause: error })
  }
  const temp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.era-tmp`)
  try {
    await writeTempFileSync(temp, bytes, options.signal)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true })
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown'
    throw new EraFileError(`Cannot write ${target}: ${String(code)}`, 'ERA_WRITE_FAILED', { cause: error })
  }

  // Verify the bytes that actually landed on disk. On mismatch roll back to the
  // backup (or remove a newly created target) and fail loudly.
  let readBack: Buffer | undefined
  try {
    readBack = await readFile(target)
  } catch {
    readBack = undefined
  }
  if (readBack === undefined || !readBack.equals(bytes)) {
    let rolledBack = false
    try {
      if (backupPath !== null) {
        const original = await readFile(backupPath)
        const rollbackTemp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.era-rollback`)
        await writeTempFileSync(rollbackTemp, original, options.signal)
        await rename(rollbackTemp, target)
        rolledBack = true
      } else {
        await rm(target, { force: true })
        rolledBack = true
      }
    } catch {
      // Best-effort rollback; the verification error below still surfaces.
    }
    throw new EraFileError(
      `Read-back verification failed after writing ${target}`
        + (rolledBack ? '; the previous state was restored' : '; rollback also failed, inspect the file manually'),
      ERA_WRITE_ERROR_CODES.VERIFY_FAILED,
    )
  }

  await appendWriteLog(options.backupRoot ?? defaultBackupRoot(), {
    at: new Date().toISOString(),
    outcome: 'write',
    target,
    backup: backupPath ?? '',
    bytes: bytes.byteLength,
    sha256: sha256Hex(bytes),
  })

  return {
    backupPath,
    bytes: bytes.byteLength,
    unchanged: false,
    sha256: sha256Hex(bytes),
    verified: true,
  }
}
