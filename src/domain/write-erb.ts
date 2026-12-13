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
import { copyFile, lstat, mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ErbEncoding } from './encoding.ts'
import { encodeAs, ERA_WRITE_ERROR_CODES } from './encode.ts'
import { isInsideRoot } from './path.ts'
import { EraFileError } from './read-erb.ts'

/** How many backups per file are kept. */
const MAX_BACKUPS_PER_FILE = 5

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
}

/** Options for {@link writeErbText}. */
export interface WriteOptions {
  /** Root for backups; defaults to `%LOCALAPPDATA%\dsh-era-harness\backups`. */
  backupRoot?: string
  /** Caller cancellation. */
  signal?: AbortSignal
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

/**
 * Default backup root: durable, per user, and outside the project tree.
 * @returns the absolute directory.
 */
export function defaultBackupRoot(): string {
  const base = process.env['LOCALAPPDATA'] ?? join(homedir(), '.local', 'share')
  return join(base, 'dsh-era-harness', 'backups')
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
  return { restoredFrom: source, backupOfCurrent, bytes: bytes.byteLength }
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

  // A no-op edit should not spray backups or touch timestamps: compare first.
  try {
    const current = await stat(target)
    if (current.size === bytes.byteLength) {
      const existing = await readFile(target)
      if (existing.equals(bytes)) return { backupPath: null, bytes: current.size, unchanged: true }
    }
  } catch {
    // Target missing or unreadable: fall through to the normal write path.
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
  return { backupPath, bytes: bytes.byteLength, unchanged: false }
}
