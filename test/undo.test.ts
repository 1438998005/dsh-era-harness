/**
 * Backup listing and byte-level restore tests.
 *
 * The important property is not "a file was restored" but "the exact bytes came
 * back": CP932, BOM and CRLF must survive an undo.
 */

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { decodeErb } from '../src/domain/encoding.ts'
import { planLineEdit } from '../src/domain/edit-erb.ts'
import { readTextFile, EraFileError } from '../src/domain/read-erb.ts'
import {
  backupDirectoryFor,
  listBackups,
  restoreErbBackup,
  writeErbText,
} from '../src/domain/write-erb.ts'

const CP932_A = Buffer.concat([
  Buffer.from('@SAY '),
  Buffer.from([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd]),
  Buffer.from('\r\n'),
])
const CP932_B = Buffer.concat([
  Buffer.from('@SAY '),
  Buffer.from([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x82, 0xbf]),
  Buffer.from('\r\n'),
])
const CP932_C = Buffer.concat([
  Buffer.from('@SAY '),
  Buffer.from([0x82, 0xc5, 0x82, 0xb7]),
  Buffer.from('\r\n'),
])

async function fixture(): Promise<{ root: string; file: string; backupRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), 'era-undo-'))
  return { root, file: join(root, 'MAIN.ERB'), backupRoot: join(root, '.backups') }
}

async function writeOnce(file: string, bytes: Buffer, backupRoot: string): Promise<void> {
  const read = await readTextFile(file, { maxBytes: 1024 })
  const text = decodeErb(bytes).text
  const plan = planLineEdit(read.text, 1, 1, text.trimEnd())
  await writeErbText(file, plan.text, read, { backupRoot })
}

describe('listBackups and restoreErbBackup', () => {
  test('lists newest first, restores exact CP932 bytes, and backs up the current file', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      await writeOnce(file, CP932_B, backupRoot)
      await writeOnce(file, CP932_C, backupRoot)

      const entries = await listBackups(file, { backupRoot })
      assert.equal(entries.length, 2)
      assert.ok((entries[0]?.bytes ?? 0) > 0)

      const latest = entries[0]
      assert.ok(latest !== undefined)
      const outcome = await restoreErbBackup(file, latest.path, { backupRoot })
      assert.deepEqual([...(await readFile(file))], [...CP932_B])
      assert.equal(outcome.bytes, CP932_B.byteLength)
      assert.equal(outcome.verified, true)
      assert.equal(outcome.sha256.length, 64)
      assert.ok(outcome.backupOfCurrent !== null)
      assert.deepEqual([...(await readFile(outcome.backupOfCurrent))], [...CP932_C])

      const oldest = entries[1]
      assert.ok(oldest !== undefined)
      await restoreErbBackup(file, oldest.path, { backupRoot })
      assert.deepEqual([...(await readFile(file))], [...CP932_A])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('keeps only five backups per file', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      for (let index = 0; index < 7; index++) {
        await writeOnce(file, index % 2 === 0 ? CP932_B : CP932_C, backupRoot)
      }
      const entries = await listBackups(file, { backupRoot })
      assert.equal(entries.length, 5)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('restores a UTF-8 BOM file byte for byte', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      const original = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('A\nB\n', 'utf8')])
      await writeFile(file, original)
      const read = await readTextFile(file, { maxBytes: 1024 })
      await writeErbText(file, 'A\nC\n', read, { backupRoot })
      const entries = await listBackups(file, { backupRoot })
      assert.equal(entries.length, 1)
      const first = entries[0]
      assert.ok(first !== undefined)
      await restoreErbBackup(file, first.path, { backupRoot })
      assert.deepEqual([...(await readFile(file))], [...original])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('rejects a backup outside the per-file directory or with another basename', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      await assert.rejects(
        restoreErbBackup(file, join(root, 'outside__MAIN.ERB'), { backupRoot }),
        (error: unknown) => error instanceof EraFileError && /ERA_BACKUP_INVALID/.test(error.message),
      )
      const dir = backupDirectoryFor(file, { backupRoot })
      await import('node:fs/promises').then(fs => fs.mkdir(dir, { recursive: true }))
      await writeFile(join(dir, '2026__OTHER.ERB'), CP932_A)
      await assert.rejects(
        restoreErbBackup(file, join(dir, '2026__OTHER.ERB'), { backupRoot }),
        (error: unknown) => error instanceof EraFileError && /ERA_BACKUP_INVALID/.test(error.message),
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('rejects a symlinked backup that resolves outside the backup directory', async (t) => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      const dir = backupDirectoryFor(file, { backupRoot })
      await import('node:fs/promises').then(fs => fs.mkdir(dir, { recursive: true }))
      const outside = join(root, 'outside.bin')
      await writeFile(outside, CP932_B)
      const link = join(dir, 'link__MAIN.ERB')
      try {
        await symlink(outside, link, 'file')
      } catch {
        t.skip('creating a file symlink needs Windows developer mode or elevation')
        return
      }
      await assert.rejects(
        restoreErbBackup(file, link, { backupRoot }),
        (error: unknown) => error instanceof EraFileError && /ERA_BACKUP_INVALID/.test(error.message),
      )
      assert.deepEqual([...(await readFile(file))], [...CP932_A])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('accepts a backup child whose name starts with two dots', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      const dir = backupDirectoryFor(file, { backupRoot })
      await import('node:fs/promises').then(fs => fs.mkdir(dir, { recursive: true }))
      const backup = join(dir, '..hidden__MAIN.ERB')
      await writeFile(backup, CP932_B)
      await restoreErbBackup(file, backup, { backupRoot })
      assert.deepEqual([...(await readFile(file))], [...CP932_B])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('returns an empty list for a file that was never written', async () => {
    const { root, file, backupRoot } = await fixture()
    try {
      await writeFile(file, CP932_A)
      assert.deepEqual(await listBackups(file, { backupRoot }), [])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
