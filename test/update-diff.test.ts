/**
 * Three-way updater comparison tests: added/updated/deleted/conflicts,
 * protected paths, plan hash stability and symlink/path rejections.
 */

import assert from 'node:assert/strict'
import { symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { buildUpdatePlan } from '../src/domain/update/diff.ts'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import type { UpdateSourceDescriptor, UpdateStateV2 } from '../src/domain/update/types.ts'
import { cleanupDir, makeState, sourceMapOf, tempDir, writeTree } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

const source: UpdateSourceDescriptor = { kind: 'dir', path: '/tmp/upstream-fixture' }

describe('update diff', () => {
  test('classifies added/updated/deleted/conflicts against base + local + upstream', async () => {
    const root = await tempDir('era-update-diff-')
    dirs.push(root)

    const baseFiles = {
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'old',
      'ERB/del.erb': 'gone-upstream',
      'ERB/mod.erb': 'base-mod',
      'ERB/delLocal.erb': 'base-dl',
      'ERB/delUp.erb': 'base-du',
      'sav/keep.sav': 'protected-base',
    }
    const localFiles = {
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'old',
      'ERB/del.erb': 'gone-upstream',
      'ERB/mod.erb': 'local-mod',
      'ERB/delUp.erb': 'local-mod-too',
      'ERB/localSame.erb': 'same',
      'ERB/localOnly.erb': 'local-only',
      'ERB/localNew.erb': 'mine',
    }
    const upstreamFiles = {
      'ERB/keep.erb': 'keep',
      'ERB/upd.erb': 'new',
      'ERB/mod.erb': 'upstream-mod',
      'ERB/delLocal.erb': 'upstream-new-dl',
      'ERB/new.erb': 'brand-new',
      'ERB/localSame.erb': 'same',
      'ERB/localNew.erb': 'theirs',
      'sav/keep.sav': 'protected-upstream',
    }
    await writeTree(root, localFiles)
    const state: UpdateStateV2 = makeState(baseFiles)
    const plan = await buildUpdatePlan({
      gameRoot: root,
      sourceFiles: sourceMapOf(upstreamFiles),
      source,
      state,
      gameVersion: '20261220',
      currentVersion: '20261201',
      now: new Date('2026-12-23T00:00:00Z'),
    })

    assert.deepEqual(plan.added, ['ERB/new.erb'])
    assert.deepEqual(plan.updated, ['ERB/upd.erb'])
    assert.deepEqual(plan.deleted, ['ERB/del.erb'])
    assert.deepEqual(
      plan.conflicts,
      [
        { path: 'ERB/delLocal.erb', reason: 'deleted-locally' },
        { path: 'ERB/delUp.erb', reason: 'deleted-upstream' },
        { path: 'ERB/localNew.erb', reason: 'local-created' },
        { path: 'ERB/mod.erb', reason: 'local-modified' },
      ].sort((a, b) => a.path.localeCompare(b.path)),
    )
    assert.deepEqual(plan.protectedSkipped, ['sav/keep.sav'])
    assert.deepEqual(plan.summary, {
      added: 1,
      updated: 1,
      deleted: 1,
      conflicts: 4,
      unchanged: 2,
      protectedSkipped: 1,
    })
    assert.equal(plan.gameVersion, '20261220')
    assert.equal(plan.currentVersion, '20261201')
    assert.match(plan.planHash, /^[0-9a-f]{64}$/)

    const samePlan = await buildUpdatePlan({
      gameRoot: root,
      sourceFiles: sourceMapOf(upstreamFiles),
      source,
      state,
      gameVersion: '20261220',
      currentVersion: '20261201',
      now: new Date('2027-01-01T00:00:00Z'),
    })
    assert.equal(samePlan.planHash, plan.planHash, 'planHash must ignore generatedAt')

    const changedPlan = await buildUpdatePlan({
      gameRoot: root,
      sourceFiles: sourceMapOf(upstreamFiles),
      source,
      state: makeState({ ...baseFiles, 'ERB/upd.erb': 'changed-base' }),
      gameVersion: '20261220',
      currentVersion: '20261201',
    })
    assert.notEqual(changedPlan.planHash, plan.planHash)
  })

  test('protected upstream paths are reported as skipped and never added', async () => {
    const root = await tempDir('era-update-diff-protected-')
    dirs.push(root)
    const upstream = {
      '.era-harness/update-state.json': '{}',
      '_备份/keep.txt': 'backup',
      'sav/test.sav': 'save',
      'debug/log.txt': 'log',
      '.git/HEAD': 'ref: refs/heads/main',
      'ERB/ok.erb': 'ok',
    }
    const plan = await buildUpdatePlan({
      gameRoot: root,
      sourceFiles: sourceMapOf(upstream),
      source,
    })
    assert.deepEqual(plan.added, ['ERB/ok.erb'])
    assert.deepEqual(
      plan.protectedSkipped,
      ['.era-harness/update-state.json', '.git/HEAD', '_备份/keep.txt', 'debug/log.txt', 'sav/test.sav'].sort((a, b) => a.localeCompare(b)),
    )
    assert.equal(plan.summary.protectedSkipped, 5)
  })

  test('first sync treats matching local files as unchanged and differing ones as local-created conflicts', async () => {
    const root = await tempDir('era-update-diff-first-')
    dirs.push(root)
    await writeTree(root, { 'ERB/same.erb': 'same', 'ERB/mine.erb': 'mine', 'ERB/only-local.erb': 'local' })
    const plan = await buildUpdatePlan({
      gameRoot: root,
      sourceFiles: sourceMapOf({ 'ERB/same.erb': 'same', 'ERB/mine.erb': 'theirs', 'ERB/fresh.erb': 'fresh' }),
      source,
    })
    assert.deepEqual(plan.added, ['ERB/fresh.erb'])
    assert.deepEqual(plan.conflicts, [{ path: 'ERB/mine.erb', reason: 'local-created' }])
    assert.equal(plan.summary.unchanged, 1)
  })

  test('rejects unsafe source paths and symlinked local targets', async () => {
    const root = await tempDir('era-update-diff-bad-')
    dirs.push(root)
    await assert.rejects(
      () => buildUpdatePlan({
        gameRoot: root,
        sourceFiles: new Map([['../evil.erb', { path: '../evil.erb', size: 1, sha256: 'a'.repeat(64) }]]),
        source,
      }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )

    await writeTree(root, { 'ERB/real.erb': 'real' })
    try {
      await symlink(join(root, 'ERB', 'real.erb'), join(root, 'ERB', 'link.erb'))
    } catch {
      // Windows without symlink privilege: skip this half.
      return
    }
    await assert.rejects(
      () => buildUpdatePlan({
        gameRoot: root,
        sourceFiles: sourceMapOf({ 'ERB/link.erb': 'theirs' }),
        source,
      }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )
  })

  test('directory target in place of a file is rejected, not silently merged', async () => {
    const root = await tempDir('era-update-diff-dir-')
    dirs.push(root)
    await writeTree(root, { 'ERB/dir/x.txt': 'x' })
    await writeFile(join(root, 'placeholder'), '')
    await assert.rejects(
      () => buildUpdatePlan({
        gameRoot: root,
        sourceFiles: sourceMapOf({ 'ERB/dir': 'theirs' }),
        source,
      }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )
  })
})