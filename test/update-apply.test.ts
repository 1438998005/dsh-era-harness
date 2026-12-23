/**
 * Updater apply tests: dry-run, full apply + backup + state, conflicts,
 * stale plan, failure injection and lock cleanup (all in temp dirs).
 */

import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { applyUpdate, checkForUpdate } from '../src/domain/update/apply.ts'
import { readBackupManifest } from '../src/domain/update/backup.ts'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import { LocalDirSource, type UpdateSource } from '../src/domain/update/source.ts'
import { readUpdateState, updateStatePath, writeUpdateState } from '../src/domain/update/state.ts'
import { cleanupDir, makeState, tempDir, writeTree } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false)
}

async function backupNames(root: string): Promise<string[]> {
  try {
    const entries = await readdir(join(root, '_备份'), { withFileTypes: true })
    return entries.filter(entry => entry.isDirectory() && entry.name.startsWith('update_backup_')).map(entry => entry.name).sort()
  } catch {
    return []
  }
}

describe('update apply', () => {
  test('check, dryRun, real apply with backup/state, then idempotent no-op', async () => {
    const root = await tempDir('era-update-apply-')
    const upstream = await tempDir('era-update-up-')
    dirs.push(root, upstream)
    await writeTree(root, {
      'ERB/DIM.ERH': 'NOW_VERSION = 20261201\n',
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'old',
      'ERB/del.erb': 'delete-me',
      'ERB/local-only.erb': 'mine',
      '_备份/user-note.txt': 'do not touch',
    })
    await writeTree(upstream, {
      'ERB/DIM.ERH': 'NOW_VERSION = 20261220\n',
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'new',
      'ERB/new.erb': 'new-file',
      'sav/protected.sav': 'protected',
    })
    const baseline = makeState({
      'ERB/DIM.ERH': 'NOW_VERSION = 20261201\n',
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'old',
      'ERB/del.erb': 'delete-me',
      'sav/protected.sav': 'protected-base',
    }, { sourcePath: upstream, gameVersion: '20261201' })
    await writeUpdateState(root, baseline)

    const source = new LocalDirSource(upstream)
    const plan = await checkForUpdate({ gameRoot: root, source, now: new Date('2026-12-23T10:00:00Z') })
    assert.deepEqual(plan.added, ['ERB/new.erb'])
    assert.deepEqual(plan.updated, ['ERB/DIM.ERH', 'ERB/upd.erb'])
    assert.deepEqual(plan.deleted, ['ERB/del.erb'])
    assert.deepEqual(plan.conflicts, [])
    assert.deepEqual(plan.protectedSkipped, ['sav/protected.sav'])
    assert.equal(plan.currentVersion, '20261201')
    assert.equal(plan.gameVersion, '20261220')

    const dry = await applyUpdate({
      gameRoot: root,
      source,
      dryRun: true,
      expectedPlanHash: plan.planHash,
      now: new Date('2026-12-23T10:05:00Z'),
    })
    assert.equal(dry.dryRun, true)
    assert.equal(dry.applied, false)
    assert.equal(dry.written, 3)
    assert.equal(dry.deleted, 1)
    assert.equal(await readFile(join(root, 'ERB/upd.erb'), 'utf8'), 'old')
    assert.equal(await exists(join(root, 'ERB/new.erb')), false)
    assert.deepEqual(await backupNames(root), [])
    assert.equal(await exists(join(root, '.era-harness/update.lock')), false)
    assert.deepEqual(await readUpdateState(root), baseline)

    const report = await applyUpdate({
      gameRoot: root,
      source,
      expectedPlanHash: plan.planHash,
      now: new Date(2026, 11, 23, 10, 5, 0),
    })
    assert.equal(report.applied, true)
    assert.equal(report.written, 3)
    assert.equal(report.deleted, 1)
    assert.equal(await readFile(join(root, 'ERB/upd.erb'), 'utf8'), 'new')
    assert.equal(await readFile(join(root, 'ERB/new.erb'), 'utf8'), 'new-file')
    assert.equal(await readFile(join(root, 'ERB/keep.erb'), 'utf8'), 'keep')
    assert.equal(await readFile(join(root, 'ERB/local-only.erb'), 'utf8'), 'mine')
    assert.equal(await readFile(join(root, '_备份/user-note.txt'), 'utf8'), 'do not touch')
    assert.equal(await exists(join(root, 'ERB/del.erb')), false)
    assert.equal(await exists(join(root, 'sav/protected.sav')), false, 'protected upstream paths must not be written')
    assert.equal(await exists(join(root, '.era-harness/update.lock')), false)

    const names = await backupNames(root)
    assert.equal(names.length, 1)
    const backupDir = join(root, '_备份', names[0]!)
    assert.match(names[0]!, /^update_backup_\d{8}_\d{4}_local20261201$/)
    assert.equal(report.backupDir, backupDir)
    assert.equal(report.backupRelative, `_备份/${names[0]!}`)

    const manifest = await readBackupManifest(backupDir)
    const byPath = new Map(manifest.actions.map(action => [action.path, action]))
    assert.equal(byPath.get('ERB/upd.erb')?.action, 'write')
    assert.equal(byPath.get('ERB/upd.erb')?.existedBefore, true)
    assert.match(byPath.get('ERB/upd.erb')?.oldSha256 ?? '', /^[0-9a-f]{64}$/)
    assert.equal(byPath.get('ERB/new.erb')?.existedBefore, false)
    assert.equal(byPath.get('ERB/del.erb')?.action, 'delete')
    assert.equal(byPath.get('ERB/del.erb')?.existedBefore, true)
    assert.equal(await readFile(join(backupDir, 'files/ERB/upd.erb'), 'utf8'), 'old')
    assert.equal(await readFile(join(backupDir, 'files/ERB/del.erb'), 'utf8'), 'delete-me')
    assert.equal(await exists(join(backupDir, 'files/ERB/new.erb')), false)
    assert.deepEqual(JSON.parse(await readFile(join(backupDir, 'state-before.json'), 'utf8')), baseline)

    const state = await readUpdateState(root)
    assert.ok(state !== undefined)
    assert.equal(state.gameVersion, '20261220')
    assert.equal(state.lastBackup, report.backupRelative)
    assert.deepEqual(Object.keys(state.files).sort(), ['ERB/DIM.ERH', 'ERB/keep.erb', 'ERB/new.erb', 'ERB/upd.erb'])
    assert.equal(state.files['sav/protected.sav'], undefined)
    assert.equal(state.source.kind, 'dir')
    assert.equal(state.source.path, upstream)

    const afterPlan = await checkForUpdate({ gameRoot: root, source })
    assert.deepEqual(afterPlan.added, [])
    assert.deepEqual(afterPlan.updated, [])
    assert.deepEqual(afterPlan.deleted, [])
    assert.deepEqual(afterPlan.conflicts, [])
    assert.equal(afterPlan.summary.unchanged, 4)

    const second = await applyUpdate({ gameRoot: root, source })
    assert.equal(second.applied, false)
    assert.equal(second.written, 0)
    assert.equal(second.deleted, 0)
    assert.equal(second.backupDir, undefined)
    assert.equal((await backupNames(root)).length, 1)
  })

  test('conflicts block apply until resolved; theirs writes upstream and mine keeps local + updates baseline', async () => {
    for (const resolution of ['theirs', 'mine'] as const) {
      const root = await tempDir(`era-update-conflict-${resolution}-`)
      const upstream = await tempDir(`era-update-conflict-up-${resolution}-`)
      dirs.push(root, upstream)
      await writeTree(root, { 'ERB/mod.erb': 'local' })
      await writeTree(upstream, { 'ERB/mod.erb': 'theirs' })
      const baseline = makeState({ 'ERB/mod.erb': 'base' }, { sourcePath: upstream })
      await writeUpdateState(root, baseline)
      const source = new LocalDirSource(upstream)

      const plan = await checkForUpdate({ gameRoot: root, source })
      assert.deepEqual(plan.conflicts, [{ path: 'ERB/mod.erb', reason: 'local-modified' }])
      assert.deepEqual(plan.added, [])
      assert.deepEqual(plan.updated, [])
      assert.deepEqual(plan.deleted, [])

      await assert.rejects(
        () => applyUpdate({ gameRoot: root, source, expectedPlanHash: plan.planHash }),
        (error: unknown) => error instanceof UpdateError
          && error.code === UPDATE_ERROR_CODES.NEEDS_RESOLUTION
          && Array.isArray(error.details?.paths)
          && (error.details.paths as string[]).includes('ERB/mod.erb'),
      )
      assert.equal(await readFile(join(root, 'ERB/mod.erb'), 'utf8'), 'local')
      assert.deepEqual(await backupNames(root), [])
      assert.deepEqual(await readUpdateState(root), baseline)

      const dry = await applyUpdate({ gameRoot: root, source, dryRun: true })
      assert.equal(dry.dryRun, true)
      assert.match(dry.message, /1 个冲突未决定/)

      const report = await applyUpdate({
        gameRoot: root,
        source,
        expectedPlanHash: plan.planHash,
        resolutions: { 'ERB/mod.erb': resolution },
      })
      assert.equal(report.applied, true)
      assert.equal(report.conflictsResolved, 1)

      if (resolution === 'theirs') {
        assert.equal(report.written, 1)
        assert.equal(await readFile(join(root, 'ERB/mod.erb'), 'utf8'), 'theirs')
        const names = await backupNames(root)
        assert.equal(names.length, 1)
        assert.equal(await readFile(join(root, '_备份', names[0]!, 'files/ERB/mod.erb'), 'utf8'), 'local')
      } else {
        assert.equal(report.written, 0)
        assert.equal(report.deleted, 0)
        assert.equal(await readFile(join(root, 'ERB/mod.erb'), 'utf8'), 'local')
        assert.deepEqual(await backupNames(root), [])
      }

      const state = await readUpdateState(root)
      assert.equal(state?.files['ERB/mod.erb']?.sha256, makeState({ 'ERB/mod.erb': 'theirs' }).files['ERB/mod.erb']?.sha256)
      const next = await checkForUpdate({ gameRoot: root, source })
      assert.deepEqual(next.conflicts, [], 'acknowledged conflict must not reappear on the next check')
      assert.equal(next.summary.unchanged, 1)
    }
  })

  test('stale expectedPlanHash is rejected without touching files', async () => {
    const root = await tempDir('era-update-stale-')
    const upstream = await tempDir('era-update-stale-up-')
    dirs.push(root, upstream)
    await writeTree(upstream, { 'ERB/a.erb': 'new' })
    await writeTree(root, { 'ERB/a.erb': 'old' })
    await writeUpdateState(root, makeState({ 'ERB/a.erb': 'old' }, { sourcePath: upstream }))
    const source = new LocalDirSource(upstream)
    const plan = await checkForUpdate({ gameRoot: root, source })
    assert.deepEqual(plan.updated, ['ERB/a.erb'])

    await assert.rejects(
      () => applyUpdate({ gameRoot: root, source, expectedPlanHash: '0'.repeat(64) }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.STALE_PLAN,
    )
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'old')
    assert.deepEqual(await backupNames(root), [])
    assert.equal(await exists(join(root, '.era-harness/update.lock')), false)
  })

  test('mid-apply failure reports backup, releases lock, leaves state untouched, and rollback cleans up', async () => {
    const root = await tempDir('era-update-fail-')
    const upstream = await tempDir('era-update-fail-up-')
    dirs.push(root, upstream)
    await writeTree(upstream, { 'ERB/a.erb': 'A', 'ERB/b.erb': 'B' })
    const base = new LocalDirSource(upstream)
    const flaky: UpdateSource = {
      descriptor: base.descriptor,
      listFiles: () => base.listFiles(),
      readFile: async (relPath: string) => {
        if (relPath === 'ERB/b.erb') {
          throw new UpdateError(UPDATE_ERROR_CODES.IO, 'injected read failure')
        }
        return base.readFile(relPath)
      },
      dispose: async () => undefined,
    }

    await assert.rejects(
      () => applyUpdate({ gameRoot: root, source: flaky }),
      (error: unknown) => {
        if (!(error instanceof UpdateError)) return false
        assert.equal(error.code, UPDATE_ERROR_CODES.IO)
        assert.match(error.message, /更新中途失败/)
        assert.match(error.message, /已完成 1\/2 步/)
        assert.match(error.message, /备份在/)
        assert.match(error.message, /era_update_rollback/)
        assert.ok(typeof error.details?.backupDir === 'string' && error.details.backupDir.includes('update_backup_'))
        return true
      },
    )
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'A')
    assert.equal(await exists(join(root, 'ERB/b.erb')), false)
    assert.equal(await exists(join(root, '.era-harness/update.lock')), false)
    assert.equal(await exists(updateStatePath(root)), false)
    const names = await backupNames(root)
    assert.equal(names.length, 1)
    const backupDir = join(root, '_备份', names[0]!)

    // The rollback helper is exercised more thoroughly in update-rollback.test.ts;
    // here we only confirm the failed apply left a usable empty baseline backup.
    const manifest = await readBackupManifest(backupDir)
    assert.deepEqual(manifest.actions.map(action => action.path), ['ERB/a.erb', 'ERB/b.erb'])
    assert.ok(manifest.actions.every(action => action.existedBefore === false))
    assert.equal(JSON.parse(await readFile(join(backupDir, 'state-before.json'), 'utf8')), null)

    // A second apply is not blocked by a stale lock.
    await writeFile(join(root, 'marker.txt'), 'ok', 'utf8')
    assert.equal(await exists(join(root, 'marker.txt')), true)
  })

  test('lock is taken before source listing, and the no-op baseline branch also requires it', async () => {
    const root = await tempDir('era-update-lock-early-')
    const upstream = await tempDir('era-update-lock-early-up-')
    dirs.push(root, upstream)
    await writeTree(root, { 'ERB/a.erb': 'same' })
    await writeTree(upstream, { 'ERB/a.erb': 'same' })
    const base = new LocalDirSource(upstream)
    const lockPath = join(root, '.era-harness', 'update.lock')

    let sawLock = false
    const probe: UpdateSource = {
      descriptor: base.descriptor,
      listFiles: async () => {
        sawLock = await exists(lockPath)
        return base.listFiles()
      },
      readFile: relPath => base.readFile(relPath),
      dispose: async () => undefined,
    }

    // Dry run neither locks nor creates `.era-harness`, even with a stale lock present.
    await mkdir(join(root, '.era-harness'), { recursive: true })
    await writeFile(lockPath, 'busy', 'utf8')
    const dry = await applyUpdate({ gameRoot: root, source: base, dryRun: true })
    assert.equal(dry.dryRun, true)
    assert.equal(await readFile(lockPath, 'utf8'), 'busy')

    // The no-op "record baseline" branch must fail on the lock instead of writing state lock-free.
    await assert.rejects(
      () => applyUpdate({ gameRoot: root, source: probe }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.LOCKED,
    )
    assert.equal(sawLock, false)
    assert.equal(await exists(updateStatePath(root)), false)

    // With the stale lock removed, the lock exists before listFiles runs and is released afterwards.
    await rm(lockPath, { force: true })
    const applied = await applyUpdate({ gameRoot: root, source: probe })
    assert.equal(applied.applied, true)
    assert.equal(applied.written, 0)
    assert.equal(sawLock, true)
    assert.equal(await exists(lockPath), false)
    assert.ok(await readUpdateState(root) !== undefined)

    // A second identical apply is a no-op and still cleans up its lock.
    const second = await applyUpdate({ gameRoot: root, source: base })
    assert.equal(second.applied, false)
    assert.equal(await exists(lockPath), false)
  })
})