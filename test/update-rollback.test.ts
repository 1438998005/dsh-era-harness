/**
 * Updater rollback tests: restore files/state, dry-run, first-update removal,
 * newest vs explicit backup selection, and backup validation errors.
 */

import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { applyUpdate } from '../src/domain/update/apply.ts'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import { rollbackUpdate } from '../src/domain/update/apply.ts'
import { LocalDirSource } from '../src/domain/update/source.ts'
import { readUpdateState, updateStatePath, writeUpdateState } from '../src/domain/update/state.ts'
import { cleanupDir, makeState, tempDir, writeTree } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

async function exists(path: string): Promise<boolean> {
  return readFile(path).then(() => true, () => false)
}

describe('update rollback', () => {
  test('restores overwritten/deleted files, removes added files, and restores prior state', async () => {
    const root = await tempDir('era-update-rollback-')
    const upstream = await tempDir('era-update-rollback-up-')
    dirs.push(root, upstream)
    const original = { 'ERB/a.erb': 'A-old', 'ERB/del.erb': 'D-old' }
    await writeTree(root, original)
    await writeTree(upstream, { 'ERB/a.erb': 'A-new', 'ERB/new.erb': 'N-new' })
    const baseline = makeState(original, { sourcePath: upstream })
    await writeUpdateState(root, baseline)
    const source = new LocalDirSource(upstream)

    const applied = await applyUpdate({ gameRoot: root, source, now: new Date(2026, 11, 23, 11, 0, 0) })
    assert.equal(applied.applied, true)
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'A-new')
    assert.equal(await readFile(join(root, 'ERB/new.erb'), 'utf8'), 'N-new')
    assert.equal(await exists(join(root, 'ERB/del.erb')), false)

    const dry = await rollbackUpdate({ gameRoot: root, dryRun: true })
    assert.equal(dry.dryRun, true)
    assert.equal(dry.rolledBack, false)
    assert.equal(dry.restored, 2)
    assert.equal(dry.removed, 1)
    assert.equal(dry.stateRestored, 'previous')
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'A-new')
    assert.equal(await exists(join(root, 'ERB/new.erb')), true)

    const rolled = await rollbackUpdate({ gameRoot: root })
    assert.equal(rolled.rolledBack, true)
    assert.equal(rolled.restored, 2)
    assert.equal(rolled.removed, 1)
    assert.equal(rolled.stateRestored, 'previous')
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'A-old')
    assert.equal(await readFile(join(root, 'ERB/del.erb'), 'utf8'), 'D-old')
    assert.equal(await exists(join(root, 'ERB/new.erb')), false)
    assert.deepEqual(await readUpdateState(root), baseline)
    assert.equal(await exists(join(root, '.era-harness/update.lock')), false)
    assert.equal(await exists(join(rolled.backupDir, 'manifest.json')), true)
  })

  test('first update rollback removes the state file (state-before null)', async () => {
    const root = await tempDir('era-update-rollback-first-')
    const upstream = await tempDir('era-update-rollback-first-up-')
    dirs.push(root, upstream)
    await writeTree(upstream, { 'ERB/a.erb': 'A', 'ERB/sub/b.erb': 'B' })
    const source = new LocalDirSource(upstream)
    const applied = await applyUpdate({ gameRoot: root, source, now: new Date(2026, 11, 23, 11, 5, 0) })
    assert.equal(applied.applied, true)
    assert.equal(await exists(join(root, 'ERB/a.erb')), true)
    assert.equal(await exists(join(root, 'ERB/sub/b.erb')), true)
    assert.ok(await readUpdateState(root) !== undefined)

    const rolled = await rollbackUpdate({ gameRoot: root })
    assert.equal(rolled.rolledBack, true)
    assert.equal(rolled.restored, 0)
    assert.equal(rolled.removed, 2)
    assert.equal(rolled.stateRestored, 'removed')
    assert.equal(await exists(join(root, 'ERB/a.erb')), false)
    assert.equal(await exists(join(root, 'ERB/sub/b.erb')), false)
    assert.equal(await exists(updateStatePath(root)), false)
    assert.equal(await readUpdateState(root), undefined)
  })

  test('newest backup is chosen by default; explicit backupDir restores an older one', async () => {
    const root = await tempDir('era-update-rollback-old-')
    const up1 = await tempDir('era-update-rollback-up1-')
    const up2 = await tempDir('era-update-rollback-up2-')
    dirs.push(root, up1, up2)
    await writeTree(root, { 'ERB/a.erb': 'v0' })
    await writeTree(up1, { 'ERB/a.erb': 'v1' })
    await writeTree(up2, { 'ERB/a.erb': 'v2' })
    await writeUpdateState(root, makeState({ 'ERB/a.erb': 'v0' }, { sourcePath: up1 }))

    const first = await applyUpdate({ gameRoot: root, source: new LocalDirSource(up1), now: new Date(2026, 11, 23, 11, 10, 0) })
    assert.equal(first.applied, true)
    const stateAfterFirst = await readUpdateState(root)
    const second = await applyUpdate({ gameRoot: root, source: new LocalDirSource(up2), now: new Date(2026, 11, 23, 11, 11, 0) })
    assert.equal(second.applied, true)
    // The second update's base is the first state; its backup has the v1 file.
    assert.equal(await readFile(join(second.backupDir!, 'files/ERB/a.erb'), 'utf8'), 'v1')
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'v2')

    const defaultRollback = await rollbackUpdate({ gameRoot: root })
    assert.equal(defaultRollback.backupDir, second.backupDir)
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'v1')
    assert.deepEqual(await readUpdateState(root), stateAfterFirst)

    const older = await rollbackUpdate({ gameRoot: root, backupDir: first.backupRelative! })
    assert.equal(older.backupDir, first.backupDir)
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'v0')
    // First update's state-before was the original baseline (v0), not null.
    assert.deepEqual(await readUpdateState(root), makeState({ 'ERB/a.erb': 'v0' }, { sourcePath: up1 }))
  })

  test('invalid backups fail readably: no backup, outside _备份, corrupted manifest', async () => {
    const root = await tempDir('era-update-rollback-bad-')
    dirs.push(root)
    await mkdir(join(root, 'ERB'), { recursive: true })
    await writeFile(join(root, 'ERB/a.erb'), 'x', 'utf8')

    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.NO_BACKUP,
    )

    const outside = await tempDir('era-update-outside-')
    dirs.push(outside)
    await mkdir(join(outside, 'update_backup_fake'), { recursive: true })
    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root, backupDir: join(outside, 'update_backup_fake') }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )
    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root, backupDir: '../update_backup_fake' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )

    const badDir = join(root, '_备份', 'update_backup_bad')
    await mkdir(badDir, { recursive: true })
    await writeFile(join(badDir, 'manifest.json'), '{ not json', 'utf8')
    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root, backupDir: '_备份/update_backup_bad' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )

    // Manifest containing an unsafe path is rejected before any write.
    const unsafeDir = join(root, '_备份', 'update_backup_unsafe')
    await mkdir(unsafeDir, { recursive: true })
    await writeFile(join(unsafeDir, 'manifest.json'), JSON.stringify({
      schemaVersion: 1,
      createdAt: '2026-12-23T00:00:00.000Z',
      gameRoot: root,
      source: { kind: 'dir', path: '/tmp/x' },
      branch: 'local',
      actions: [{ path: '../escape.erb', action: 'write', existedBefore: true }],
    }), 'utf8')
    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root, backupDir: '_备份/update_backup_unsafe' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )
  })

  test('symlinked _备份 is refused for backup, lookup and rollback', async (t) => {
    const root = await tempDir('era-update-symlink-')
    const upstream = await tempDir('era-update-symlink-up-')
    const outside = await tempDir('era-update-symlink-out-')
    dirs.push(root, upstream, outside)
    await writeTree(root, { 'ERB/a.erb': 'old' })
    await writeTree(upstream, { 'ERB/a.erb': 'new' })
    await writeUpdateState(root, makeState({ 'ERB/a.erb': 'old' }, { sourcePath: upstream }))
    try {
      await symlink(outside, join(root, '_备份'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      t.skip('directory symlinks need elevated privileges on this Windows host')
      return
    }
    const source = new LocalDirSource(upstream)
    await assert.rejects(
      () => applyUpdate({ gameRoot: root, source, now: new Date(2026, 11, 23, 12, 0, 0) }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'old')
    assert.deepEqual(await readdir(outside), [])
    assert.equal(await readFile(join(root, '.era-harness/update.lock'), 'utf8').then(() => true, () => false), false)

    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )
    await assert.rejects(
      () => rollbackUpdate({ gameRoot: root, backupDir: '_备份/update_backup_fake' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_BACKUP,
    )
  })
})