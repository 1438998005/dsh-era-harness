import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { createIsolatedGame, disposeIsolatedGame, normalizeExcludePaths, shouldCopyEntry } from '../src/domain/engine/isolate.ts'

async function makeSource(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'era-iso-src-'))
  await mkdir(join(root, 'ERB'), { recursive: true })
  await mkdir(join(root, 'CSV'), { recursive: true })
  await mkdir(join(root, 'sav'), { recursive: true })
  await mkdir(join(root, '_备份'), { recursive: true })
  await mkdir(join(root, 'logs'), { recursive: true })
  await mkdir(join(root, 'debug'), { recursive: true })
  await mkdir(join(root, '.git'), { recursive: true })
  await mkdir(join(root, '.era-harness', 'cache'), { recursive: true })
  await mkdir(join(root, 'archive', 'nested'), { recursive: true })
  await writeFile(join(root, 'emuera.config'), 'config', 'utf8')
  await writeFile(join(root, 'ERB', 'A.ERB'), 'PRINT 1', 'utf8')
  await writeFile(join(root, 'CSV', 'X.CSV'), 'csv', 'utf8')
  await writeFile(join(root, 'sav', 'save.dat'), 'save', 'utf8')
  await writeFile(join(root, '_备份', 'old.ERB'), 'old', 'utf8')
  await writeFile(join(root, 'logs', 'run.log'), 'log', 'utf8')
  await writeFile(join(root, 'debug', 'console.log'), 'debug', 'utf8')
  await writeFile(join(root, '.git', 'config'), 'git', 'utf8')
  await writeFile(join(root, '.era-harness', 'cache', 'old.tar.gz'), 'cache', 'utf8')
  await writeFile(join(root, 'archive', 'nested', 'old.ERB'), 'archive', 'utf8')
  await writeFile(join(root, 'Analysis.log'), 'analysis', 'utf8')
  await writeFile(join(root, 'emuera.log'), 'error', 'utf8')
  await writeFile(join(root, 'lazyloading.bin'), 'index', 'utf8')
  await writeFile(join(root, 'lazyloading.dat'), 'index-dat', 'utf8')
  await writeFile(join(root, 'lazyloadingfiles.bin'), 'index2', 'utf8')
  await writeFile(join(root, 'Emuera.exe'), 'engine', 'utf8')
  return root
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

describe('shouldCopyEntry', () => {
  test('keeps game files and drops generated state', () => {
    assert.equal(shouldCopyEntry('emuera.config'), true)
    assert.equal(shouldCopyEntry('ERB/A.ERB'), true)
    assert.equal(shouldCopyEntry('_备份/old.ERB'), false)
    assert.equal(shouldCopyEntry('logs/run.log'), false)
    assert.equal(shouldCopyEntry('debug/console.log'), false)
    assert.equal(shouldCopyEntry('.git/config'), false)
    assert.equal(shouldCopyEntry('.era-harness/cache/old.tar.gz'), false)
    assert.equal(shouldCopyEntry('Analysis.log'), false)
    assert.equal(shouldCopyEntry('lazyloading.bin'), false)
    assert.equal(shouldCopyEntry('lazyloading.dat'), false)
    assert.equal(shouldCopyEntry('sav/save.dat'), false)
    assert.equal(shouldCopyEntry('sav/save.dat', true), true)
  })

  test('drops excluded prefixes without dropping similarly named siblings', () => {
    assert.equal(shouldCopyEntry('archive/nested/old.ERB', false, ['archive']), false)
    assert.equal(shouldCopyEntry('archive/nested/old.ERB', false, ['archive/nested']), false)
    assert.equal(shouldCopyEntry('archive/nested/old.ERB', false, ['ARCHIVE/NESTED/OLD.ERB']), false)
    assert.equal(shouldCopyEntry('archive2/keep.ERB', false, ['archive']), true)
    assert.equal(shouldCopyEntry('ERB/A.ERB', false, ['archive']), true)
  })

  test('normalizes and validates exclusion prefixes', () => {
    assert.deepEqual(normalizeExcludePaths([' archive\\nested/ ', 'archive/nested']), ['archive/nested'])
    assert.throws(() => normalizeExcludePaths(['']), /非空/)
    assert.throws(() => normalizeExcludePaths(['../outside']), /\.\./)
    assert.throws(() => normalizeExcludePaths(['C:\\outside']), /相对路径/)
  })
})

describe('createIsolatedGame', () => {
  test('copies the engine and game data, skipping disposable entries', async () => {
    const source = await makeSource()
    const copy = await createIsolatedGame({ gameRoot: source, enginePath: join(source, 'Emuera.exe') })
    try {
      assert.equal(await readFile(join(copy.root, 'emuera.config'), 'utf8'), 'config')
      assert.equal(await readFile(join(copy.root, 'ERB', 'A.ERB'), 'utf8'), 'PRINT 1')
      assert.equal(await readFile(join(copy.root, 'CSV', 'X.CSV'), 'utf8'), 'csv')
      assert.equal(await readFile(copy.enginePath, 'utf8'), 'engine')
      assert.equal(await exists(join(copy.root, '_备份')), false)
      assert.equal(await exists(join(copy.root, 'logs')), false)
      assert.equal(await exists(join(copy.root, 'debug')), false)
      assert.equal(await exists(join(copy.root, '.git')), false)
      assert.equal(await exists(join(copy.root, '.era-harness')), false)
      assert.equal(await exists(join(copy.root, 'Analysis.log')), false)
      assert.equal(await exists(join(copy.root, 'lazyloading.bin')), false)
      assert.equal(await exists(join(copy.root, 'lazyloading.dat')), false)
      assert.equal(await exists(join(copy.root, 'sav')), false)
      assert.ok(copy.copyDurationMs >= 0)
    } finally {
      await disposeIsolatedGame(copy.root)
      await disposeIsolatedGame(source)
    }
  })

  test('copies saves only when requested', async () => {
    const source = await makeSource()
    const copy = await createIsolatedGame({
      gameRoot: source,
      enginePath: join(source, 'Emuera.exe'),
      copySaves: true,
    })
    try {
      assert.equal(await readFile(join(copy.root, 'sav', 'save.dat'), 'utf8'), 'save')
    } finally {
      await disposeIsolatedGame(copy.root)
      await disposeIsolatedGame(source)
    }
  })

  test('omits excluded trees from the copy', async () => {
    const source = await makeSource()
    const copy = await createIsolatedGame({
      gameRoot: source,
      enginePath: join(source, 'Emuera.exe'),
      exclude: ['archive'],
    })
    try {
      assert.equal(await exists(join(copy.root, 'archive')), false)
      assert.equal(await readFile(join(copy.root, 'ERB', 'A.ERB'), 'utf8'), 'PRINT 1')
    } finally {
      await disposeIsolatedGame(copy.root)
      await disposeIsolatedGame(source)
    }
  })

  test('copies an engine that lives outside the game root', async () => {
    const source = await makeSource()
    const engineDir = await mkdtemp(join(tmpdir(), 'era-iso-engine-'))
    const enginePath = join(engineDir, 'Outside.exe')
    await writeFile(enginePath, 'outside engine', 'utf8')
    const copy = await createIsolatedGame({ gameRoot: source, enginePath })
    try {
      assert.equal(await readFile(copy.enginePath, 'utf8'), 'outside engine')
      assert.equal(copy.enginePath.startsWith(copy.root), true)
    } finally {
      await disposeIsolatedGame(copy.root)
      await disposeIsolatedGame(source)
      await disposeIsolatedGame(engineDir)
    }
  })

  test('rejects a copy parent inside the game root', async () => {
    const source = await makeSource()
    try {
      await assert.rejects(
        createIsolatedGame({
          gameRoot: source,
          enginePath: join(source, 'Emuera.exe'),
          tempParent: join(source, 'tmp'),
        }),
        /工程根内/,
      )
    } finally {
      await disposeIsolatedGame(source)
    }
  })

  test('cleans the copy and reports a missing directory as cleaned', async () => {
    const source = await makeSource()
    const copy = await createIsolatedGame({ gameRoot: source, enginePath: join(source, 'Emuera.exe') })
    const first = await disposeIsolatedGame(copy.root)
    assert.equal(first.cleaned, true)
    assert.equal(await exists(copy.root), false)
    const second = await disposeIsolatedGame(copy.root)
    assert.equal(second.cleaned, true)
    await disposeIsolatedGame(source)
  })

  test('returns a file engine after copying', async () => {
    const source = await makeSource()
    const copy = await createIsolatedGame({ gameRoot: source, enginePath: join(source, 'Emuera.exe') })
    try {
      assert.equal((await stat(copy.enginePath)).isFile(), true)
    } finally {
      await disposeIsolatedGame(copy.root)
      await disposeIsolatedGame(source)
    }
  })
})
