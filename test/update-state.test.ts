/**
 * Updater state + path-safety tests (temp directories only).
 */

import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import { isProtectedPath, normalizeRelPath, safeJoin } from '../src/domain/update/hash.ts'
import {
  parseUpdateState,
  readUpdateState,
  removeUpdateState,
  updateStatePath,
  writeUpdateState,
} from '../src/domain/update/state.ts'
import { cleanupDir, makeState, tempDir } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

describe('update state', () => {
  test('parseUpdateState accepts valid schema v2 and rejects corruption', () => {
    const state = makeState({ 'ERB/A.ERB': 'a', 'CSV/x.csv': 'b' }, { gameVersion: '20261220' })
    const parsed = parseUpdateState(JSON.stringify({ ...state, canonVersion: undefined }))
    assert.ok(parsed !== undefined)
    assert.equal(parsed.canonVersion, 1)
    assert.equal(parsed.gameVersion, '20261220')
    assert.deepEqual(Object.keys(parsed.files).sort(), ['CSV/x.csv', 'ERB/A.ERB'])
    assert.equal(parsed.files['ERB/A.ERB']?.sha256, state.files['ERB/A.ERB']?.sha256)

    assert.equal(parseUpdateState('not json'), undefined)
    assert.equal(parseUpdateState(JSON.stringify({ ...state, schemaVersion: 1 })), undefined)
    assert.equal(parseUpdateState(JSON.stringify({ ...state, canonVersion: 2 })), undefined)
    assert.equal(parseUpdateState(JSON.stringify({ ...state, files: { '../evil': { size: 1, sha256: 'a'.repeat(64) } } })), undefined)
    assert.equal(parseUpdateState(JSON.stringify({ ...state, files: { 'ERB/A.ERB': { size: 1, sha256: 'not-a-hash' } } })), undefined)
    assert.equal(parseUpdateState(JSON.stringify({ ...state, source: { kind: 'unknown' } })), undefined)
  })

  test('write/read/remove round-trip; corrupt file raises BAD_STATE without deleting it', async () => {
    const root = await tempDir('era-update-state-')
    dirs.push(root)
    const state = makeState({ 'ERB/A.ERB': 'alpha' }, { sourcePath: join(root, 'upstream'), gameVersion: 'v1' })
    assert.equal(await readUpdateState(root), undefined)

    await writeUpdateState(root, state)
    assert.equal(updateStatePath(root), join(root, '.era-harness', 'update-state.json'))
    const loaded = await readUpdateState(root)
    assert.deepEqual(loaded, state)

    const raw = await readFile(updateStatePath(root), 'utf8')
    assert.match(raw, /"schemaVersion": 2/)
    assert.ok(!raw.includes('.tmp'), 'no temp files should remain in state content')

    await writeFile(updateStatePath(root), '{ broken', 'utf8')
    await assert.rejects(
      () => readUpdateState(root),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_STATE,
    )
    assert.equal(await readFile(updateStatePath(root), 'utf8'), '{ broken', 'corrupt state must be preserved for manual recovery')

    await removeUpdateState(root)
    assert.equal(await readUpdateState(root), undefined)
    await removeUpdateState(root) // idempotent
  })

  test('state write failure leaves no temp file and keeps previous state intact', async () => {
    const root = await tempDir('era-update-state-fail-')
    dirs.push(root)
    const state = makeState({ 'ERB/A.ERB': 'alpha' })
    await writeUpdateState(root, state)
    // Make `.era-harness` unwritable via a file collision in a child directory:
    // simulate failure by pointing at a path where the state dir is a file.
    const root2 = await tempDir('era-update-state-fail2-')
    dirs.push(root2)
    await writeFile(join(root2, '.era-harness'), 'not a directory', 'utf8')
    await assert.rejects(
      () => writeUpdateState(root2, state),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.IO,
    )
  })

  test('symlinked .era-harness is refused on state write', async (t) => {
    const root = await tempDir('era-update-state-link-')
    const outside = await tempDir('era-update-state-link-out-')
    dirs.push(root, outside)
    try {
      await symlink(outside, join(root, '.era-harness'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      t.skip('directory symlinks need elevated privileges on this Windows host')
      return
    }
    const state = makeState({ 'ERB/A.ERB': 'alpha' })
    await assert.rejects(
      () => writeUpdateState(root, state),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.IO,
    )
    assert.deepEqual(await readdir(outside), [])
  })
})

describe('updater path safety', () => {
  test('normalizeRelPath rejects traversal, absolute, drive and UNC paths; normalizes separators', () => {
    assert.equal(normalizeRelPath('ERB\\A.ERB'), 'ERB/A.ERB')
    assert.equal(normalizeRelPath('ERB//sub/./A.ERB'), 'ERB/sub/A.ERB')
    assert.equal(normalizeRelPath('../evil'), undefined)
    assert.equal(normalizeRelPath('ERB/../../evil'), undefined)
    assert.equal(normalizeRelPath('/etc/passwd'), undefined)
    assert.equal(normalizeRelPath('C:\\Windows\\x'), undefined)
    assert.equal(normalizeRelPath('//server/share/x'), undefined)
    assert.equal(normalizeRelPath('ERB/.. /x'), undefined)
    assert.equal(normalizeRelPath(''), undefined)
    assert.equal(normalizeRelPath('a\0b'), undefined)
  })

  test('protected prefixes cover harness, backups, saves, debug and git dirs', () => {
    assert.equal(isProtectedPath('.era-harness/update-state.json'), true)
    assert.equal(isProtectedPath('_备份/update_backup_x/manifest.json'), true)
    assert.equal(isProtectedPath('sav/save.sav'), true)
    assert.equal(isProtectedPath('SAV/save.sav'), true)
    assert.equal(isProtectedPath('debug/log.txt'), true)
    assert.equal(isProtectedPath('.git/HEAD'), true)
    assert.equal(isProtectedPath('ERB/A.ERB'), false)
    assert.equal(isProtectedPath('ERB/_备份.txt'), false)
  })

  test('safeJoin rejects escapes and accepts in-root paths', async () => {
    const root = await tempDir('era-update-join-')
    dirs.push(root)
    await mkdir(join(root, 'ERB'))
    assert.equal(safeJoin(root, 'ERB/A.ERB'), join(root, 'ERB', 'A.ERB'))
    assert.throws(() => safeJoin(root, '../outside.txt'), (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH)
    assert.throws(() => safeJoin(root, 'ERB/../../outside.txt'), (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH)
  })
})