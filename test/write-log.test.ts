/**
 * Write-log tests: every successful write or restore leaves one audit row,
 * keyed by target; an unchanged write leaves none.
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, test } from 'node:test'
import { listBackups, readWriteLog, restoreErbBackup, writeErbText, writeLogPath } from '../src/domain/write-erb.ts'

/** Directories created by the running test case, removed after each. */
const dirs: string[] = []

async function tmpDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'era-write-log-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir !== undefined) await rm(dir, { recursive: true, force: true })
  }
})

describe('write-log', () => {
  test('one row per write, newest first, filtered by target', async () => {
    const root = await tmpDir()
    const file = join(root, 'target.erb')
    await writeErbText(file, 'A\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    await writeErbText(file, 'B\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    const rows = await readWriteLog(file, { backupRoot: root }, 10)
    assert.equal(rows.length, 2)
    assert.equal(rows[0]?.outcome, 'write')
    assert.equal(rows[0]?.bytes, 2)
    assert.match(rows[0]?.sha256 ?? '', /^[0-9a-f]{64}$/)
    assert.notEqual(rows[0]?.sha256, rows[1]?.sha256)
  })

  test('an unchanged write is not logged', async () => {
    const root = await tmpDir()
    const file = join(root, 'same.erb')
    await writeErbText(file, 'X\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    const again = await writeErbText(file, 'X\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    assert.equal(again.unchanged, true)
    const rows = await readWriteLog(file, { backupRoot: root }, 10)
    assert.equal(rows.length, 1)
  })

  test('a restore is logged with its backup source', async () => {
    const root = await tmpDir()
    const file = join(root, 'undo.erb')
    await writeErbText(file, 'first\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    await writeErbText(file, 'second\n', { encoding: 'utf-8', bom: false }, { backupRoot: root })
    const backups = await listBackups(file, { backupRoot: root })
    assert.ok(backups.length >= 1)
    await restoreErbBackup(file, backups[0]!.path, { backupRoot: root })
    const rows = await readWriteLog(file, { backupRoot: root }, 10)
    assert.equal(rows[0]?.outcome, 'restore')
    assert.equal(rows[0]?.backup, backups[0]!.path)
    assert.equal(rows.length, 3)
  })

  test('a missing log reads as an empty list', async () => {
    const root = await tmpDir()
    assert.deepEqual(await readWriteLog(join(root, 'none.erb'), { backupRoot: root }), [])
  })

  test('writeLogPath lands inside the backup root', async () => {
    const root = await tmpDir()
    assert.equal(writeLogPath({ backupRoot: root }), join(root, 'write-log.tsv'))
  })
})
