/**
 * Streaming `.tar.gz` parser + TarSource/LocalDirSource tests (temp fixtures).
 */

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { UPDATE_ERROR_CODES, UpdateError } from '../src/domain/update/errors.ts'
import { createUpdateSource, LocalDirSource, TarSource } from '../src/domain/update/source.ts'
import { parseTarGz } from '../src/domain/update/tar.ts'
import { buildTarGz, cleanupDir, tempDir, writeTree } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

describe('tar.gz parser', () => {
  test('strips the leading archive root, handles empty/binary files, skips non-regular entries and rejects unsafe paths', async () => {
    const gz = buildTarGz([
      { path: 'eratw-develop/', type: 'dir' },
      { path: 'eratw-develop/ERB/a.erb', content: 'PRINTL 你好\n' },
      { path: 'eratw-develop/empty.txt', content: '' },
      { path: 'eratw-develop/data/bin.dat', content: Buffer.from([0, 1, 2, 255]) },
      { path: 'eratw-develop/link', typeflag: '2' },
      { path: '../escape.txt', content: 'evil' },
      { path: '/abs/evil.txt', content: 'evil' },
    ])
    const files = new Map<string, Buffer>()
    const summary = await parseTarGz(gz, (rel, data) => {
      files.set(rel, data)
    })
    assert.deepEqual([...files.keys()].sort(), ['ERB/a.erb', 'data/bin.dat', 'empty.txt'])
    assert.equal(files.get('ERB/a.erb')?.toString('utf8'), 'PRINTL 你好\n')
    assert.deepEqual([...files.get('data/bin.dat')!], [0, 1, 2, 255])
    assert.equal(files.get('empty.txt')?.length, 0)
    assert.equal(summary.files, 3)
    assert.equal(summary.bytes, Buffer.byteLength('PRINTL 你好\n') + 4)
    assert.equal(summary.rejected.length, 2)
    assert.ok(summary.rejected.includes('../escape.txt'))
    assert.ok(summary.rejected.includes('/abs/evil.txt'))
  })

  test('handles archives without a directory entry (no root stripping)', async () => {
    const gz = buildTarGz([
      { path: 'ERB/x.erb', content: 'x' },
      { path: 'ERB/y.erb', content: 'y' },
    ])
    const files: string[] = []
    const summary = await parseTarGz(gz, rel => { files.push(rel) })
    assert.deepEqual(files, ['ERB/x.erb', 'ERB/y.erb'])
    assert.equal(summary.files, 2)
    assert.equal(summary.rejected.length, 0)
  })

  test('invalid gzip input raises a readable TAR error', async () => {
    await assert.rejects(
      () => parseTarGz(Buffer.from('this is not gzip'), () => undefined),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.TAR,
    )
  })
})

describe('update sources', () => {
  test('LocalDirSource hashes files, skips hidden/excluded dirs and symlinks, and validates readFile', async () => {
    const dir = await tempDir('era-update-src-dir-')
    dirs.push(dir)
    await writeTree(dir, {
      'ERB/a.erb': 'alpha',
      'CSV/x.csv': 'csv',
      '.hidden/secret.erb': 'hidden',
      'sav/s.sav': 'save',
      'debug/d.log': 'log',
      '_备份/b.txt': 'backup',
      'node_modules/m.js': 'module',
      'ERB/nested/deep/b.erb': 'beta',
    })
    const source = new LocalDirSource(dir)
    const files = await source.listFiles()
    assert.deepEqual([...files.keys()].sort(), ['CSV/x.csv', 'ERB/a.erb', 'ERB/nested/deep/b.erb'])
    assert.equal(files.get('ERB/a.erb')?.size, 5)
    assert.match(files.get('ERB/a.erb')?.sha256 ?? '', /^[0-9a-f]{64}$/)
    assert.equal((await source.readFile('ERB/a.erb')).toString('utf8'), 'alpha')
    await assert.rejects(
      () => source.readFile('ERB/missing.erb'),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )
  })

  test('TarSource extracts to cache, lists stripped paths, reads files, and rejects unsafe archives', async () => {
    const dir = await tempDir('era-update-src-tar-')
    dirs.push(dir)
    const goodPath = join(dir, 'good.tar.gz')
    await writeFile(goodPath, buildTarGz([
      { path: 'eratw-develop/', type: 'dir' },
      { path: 'eratw-develop/ERB/a.erb', content: 'from-tar' },
      { path: 'eratw-develop/ERB/b.erb', content: 'second' },
    ]))
    const good = new TarSource(goodPath)
    assert.equal(good.descriptor.kind, 'tar')
    assert.equal(good.descriptor.path, goodPath)
    const files = await good.listFiles()
    assert.deepEqual([...files.keys()].sort(), ['ERB/a.erb', 'ERB/b.erb'])
    assert.equal((await good.readFile('ERB/a.erb')).toString('utf8'), 'from-tar')
    await assert.rejects(
      () => good.readFile('../evil'),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_PATH,
    )
    await good.dispose?.()

    const evilPath = join(dir, 'evil.tar.gz')
    await writeFile(evilPath, buildTarGz([
      { path: 'eratw-develop/', type: 'dir' },
      { path: 'eratw-develop/ERB/ok.erb', content: 'ok' },
      { path: '../escape.erb', content: 'evil' },
    ]))
    const evil = new TarSource(evilPath)
    await assert.rejects(
      () => evil.listFiles(),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.TAR && /不安全/.test(error.message),
    )
    await evil.dispose?.()
  })

  test('createUpdateSource picks dir/tar for localPath, rejects .zip, and requires absolute paths', async () => {
    const dir = await tempDir('era-update-create-src-')
    dirs.push(dir)
    const upDir = join(dir, 'upstream')
    await mkdir(upDir)
    await writeTree(upDir, { 'ERB/a.erb': 'a' })
    const dirSource = await createUpdateSource({ gameRoot: dir, localPath: upDir })
    assert.ok(dirSource instanceof LocalDirSource)
    assert.equal(dirSource.descriptor.kind, 'dir')

    const tarPath = join(dir, 'up.tar.gz')
    await writeFile(tarPath, buildTarGz([{ path: 'ERB/a.erb', content: 'a' }]))
    const tarSource = await createUpdateSource({ gameRoot: dir, localPath: tarPath })
    assert.ok(tarSource instanceof TarSource)

    const zipPath = join(dir, 'up.zip')
    await writeFile(zipPath, 'PK fake')
    await assert.rejects(
      () => createUpdateSource({ gameRoot: dir, localPath: zipPath }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_SOURCE && /zip/i.test(error.message),
    )

    await assert.rejects(
      () => createUpdateSource({ gameRoot: dir, localPath: 'relative/path' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_SOURCE,
    )
    await assert.rejects(
      () => createUpdateSource({ gameRoot: dir, source: 'local' }),
      (error: unknown) => error instanceof UpdateError && error.code === UPDATE_ERROR_CODES.BAD_SOURCE,
    )
  })
})