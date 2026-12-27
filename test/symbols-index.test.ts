/**
 * Symbol index tests: building, caching, resolving and the dead-call report.
 *
 * The cache is the risky part — a stale index would answer "no callers" for a
 * function the user just wired up — so the invalidation cases are tested
 * explicitly rather than assumed.
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import {
  buildSymbolIndex,
  clearSymbolCache,
  lookup,
  referencesByFile,
  unresolvedReferences,
} from '../src/domain/symbols/index.ts'

/**
 * Write one source file, creating parents.
 * @param path - absolute target.
 * @param text - file content.
 */
async function write(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

/**
 * Run one case inside a throw-away project root.
 * @param run - receives the root.
 */
async function withProject(run: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'era-symbols-'))
  clearSymbolCache()
  try {
    await run(root)
  } finally {
    clearSymbolCache()
    await rm(root, { recursive: true, force: true })
  }
}

describe('buildSymbolIndex', () => {
  test('finds a function defined under ERB/', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@GREET(ARG)\n\tRETURN\n')
      const index = await buildSymbolIndex(root)
      const result = lookup(index, 'greet')
      assert.equal(result.functions.length, 1)
      assert.equal(result.functions[0]!.file, 'ERB/A.ERB')
      assert.equal(result.functions[0]!.line, 1)
    })
  })

  test('folds case, because Emuera ignores case in function names', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@Greet\n\tRETURN\n\tCALL GREET\n')
      const index = await buildSymbolIndex(root)
      assert.equal(lookup(index, 'GREET').functions.length, 1)
      assert.equal(lookup(index, 'greet').references.length, 1)
    })
  })

  test('collects references from several files', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@GREET\n\tRETURN\n')
      await write(join(root, 'ERB', 'B.ERB'), '@B\n\tCALL GREET\n\tCALL GREET\n')
      await write(join(root, 'ERB', 'C.ERB'), '@C\n\tLOCAL = GREET()\n')
      const index = await buildSymbolIndex(root)
      const result = lookup(index, 'GREET')
      assert.equal(result.references.length, 3)
      assert.deepEqual(referencesByFile(result.references, 5), [
        { file: 'ERB/B.ERB', count: 2 },
        { file: 'ERB/C.ERB', count: 1 },
      ])
      assert.equal(result.unresolved, false)
    })
  })

  test('reports a CALL whose target is defined nowhere', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALL MISSING\n')
      const index = await buildSymbolIndex(root)
      const result = lookup(index, 'MISSING')
      assert.equal(result.unresolved, true)
      assert.equal(result.references.length, 1)
      assert.deepEqual(unresolvedReferences(index, 10), [
        { name: 'MISSING', via: 'CALL', file: 'ERB/A.ERB', line: 2 },
      ])
    })
  })

  test('does not report an expression-only name as missing', async () => {
    await withProject(async root => {
      // `ABS` is an engine built-in: no ERB definition exists, and that is fine.
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tLOCAL = ABS(-1)\n')
      const index = await buildSymbolIndex(root)
      assert.equal(lookup(index, 'ABS').unresolved, false)
      assert.deepEqual(unresolvedReferences(index, 10), [])
    })
  })

  test('keeps two functions with the same label name apart', async () => {
    await withProject(async root => {
      await write(
        join(root, 'ERB', 'A.ERB'),
        '@FIRST\n$DONE\n\tGOTO DONE\n@SECOND\n$DONE\n\tGOTO DONE\n',
      )
      const index = await buildSymbolIndex(root)
      const result = lookup(index, 'DONE')
      assert.equal(result.labels.length, 2)
      assert.equal(result.references.length, 2)
      assert.equal(result.unresolved, false)
    })
  })

  test('reports a GOTO with no matching label in its function', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n$HERE\n\tGOTO ELSEWHERE\n')
      const index = await buildSymbolIndex(root)
      assert.deepEqual(unresolvedReferences(index, 10), [
        { name: 'ELSEWHERE', via: 'GOTO', file: 'ERB/A.ERB', line: 3 },
      ])
    })
  })

  test('indexes .erh so #DEFINE and ERH-level functions are visible', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'VARS.ERH'), '#DEFINE MAX_LEVEL 99\n')
      const index = await buildSymbolIndex(root)
      assert.equal(index.macros.get('MAX_LEVEL')?.length, 1)
      assert.equal(lookup(index, 'MAX_LEVEL').macros.length, 1)
    })
  })

  test('walks a bare script directory when there is no ERB/ subdirectory', async () => {
    await withProject(async root => {
      await write(join(root, 'A.ERB'), '@BARE\n\tRETURN\n')
      const index = await buildSymbolIndex(root)
      assert.equal(lookup(index, 'BARE').functions.length, 1)
    })
  })
})

describe('symbol cache', () => {
  test('a second build re-reads nothing', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tRETURN\n')
      const first = await buildSymbolIndex(root)
      assert.equal(first.reReadFiles, 1)
      const second = await buildSymbolIndex(root)
      assert.equal(second.reReadFiles, 0)
      assert.equal(second.fileCount, 1)
    })
  })

  test('re-reads only the file that changed', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tRETURN\n')
      await write(join(root, 'ERB', 'B.ERB'), '@B\n\tRETURN\n')
      await buildSymbolIndex(root)
      // Change the length as well as the content: a same-size rewrite could
      // land inside the filesystem's mtime resolution and look unchanged.
      await write(join(root, 'ERB', 'B.ERB'), '@B\n\tCALL A\n\tCALL A\n')
      const next = await buildSymbolIndex(root)
      assert.equal(next.reReadFiles, 1)
      assert.equal(lookup(next, 'A').references.length, 2)
    })
  })

  test('refresh ignores the cache', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tRETURN\n')
      await buildSymbolIndex(root)
      const refreshed = await buildSymbolIndex(root, { refresh: true })
      assert.equal(refreshed.reReadFiles, 1)
    })
  })

  test('switching roots drops the previous project', async () => {
    await withProject(async first => {
      await write(join(first, 'ERB', 'A.ERB'), '@ONLY_IN_FIRST\n\tRETURN\n')
      await buildSymbolIndex(first)
      const second = await mkdtemp(join(tmpdir(), 'era-symbols-'))
      try {
        await write(join(second, 'ERB', 'A.ERB'), '@ONLY_IN_SECOND\n\tRETURN\n')
        const index = await buildSymbolIndex(second)
        assert.equal(lookup(index, 'ONLY_IN_FIRST').functions.length, 0)
        assert.equal(lookup(index, 'ONLY_IN_SECOND').functions.length, 1)
      } finally {
        await rm(second, { recursive: true, force: true })
      }
    })
  })
})

describe('CALLSHARP plugin methods', () => {
  /**
   * Write raw bytes (a fake assembly with metadata strings) under the project.
   * @param path - absolute target.
   * @param text - latin1 text whose bytes become the file.
   */
  async function writeBytes(path: string, text: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, Buffer.from(text, 'latin1'))
  }

  test('resolves CALLSHARP against a method name in plugins/*.dll', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALLSHARP CHAT("hi")\n')
      await writeBytes(
        join(root, 'plugins', 'Demo.dll'),
        'MZ\0\0PluginManifest\0ChatMethod\0JsonEncodeMethod\0',
      )
      const index = await buildSymbolIndex(root)
      assert.equal(index.pluginDir, 'plugins')
      assert.equal(index.pluginDlls, 1)
      assert.equal(index.pluginMethods.has('CHAT'), true)
      assert.equal(index.pluginMethods.has('JSONENCODE'), true)
      assert.equal(lookup(index, 'CHAT').unresolved, false)
      assert.deepEqual(unresolvedReferences(index, 10), [])
    })
  })

  test('resolves a plugin-prefixed method such as AIKEYSEAL', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALLSHARP AIKEYSEAL("k")\n\tCALLSHARP AIDEFAULTCONFIG()\n')
      await writeBytes(
        join(root, 'Plugins', 'AiKeyProtect.dll'),
        'MZ\0PluginManifest\0AiKeyProtect\0SealMethod\0DefaultConfigMethod\0',
      )
      const index = await buildSymbolIndex(root)
      assert.equal(index.pluginDir, 'Plugins')
      assert.equal(index.pluginMethods.has('AIKEYSEAL'), true)
      assert.equal(index.pluginMethods.has('AIDEFAULTCONFIG'), true)
      assert.deepEqual(unresolvedReferences(index, 10), [])
    })
  })

  test('keeps a CALLSHARP target unresolved when no plugin provides it', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALLSHARP CHAT("hi")\n\tCALLSHARP NOPE()\n')
      await writeBytes(join(root, 'Plugins', 'Demo.dll'), 'MZ\0PluginManifest\0ChatMethod\0')
      const index = await buildSymbolIndex(root)
      assert.equal(lookup(index, 'CHAT').unresolved, false)
      assert.equal(lookup(index, 'NOPE').unresolved, true)
      assert.deepEqual(unresolvedReferences(index, 10), [
        { name: 'NOPE', via: 'CALLSHARP', file: 'ERB/A.ERB', line: 3 },
      ])
    })
  })

  test('reports CALLSHARP as unresolved when the project has no plugin directory', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALLSHARP CHAT("hi")\n')
      const index = await buildSymbolIndex(root)
      assert.equal(index.pluginDir, '')
      assert.equal(index.pluginDlls, 0)
      assert.equal(lookup(index, 'CHAT').unresolved, true)
      assert.deepEqual(unresolvedReferences(index, 10), [
        { name: 'CHAT', via: 'CALLSHARP', file: 'ERB/A.ERB', line: 2 },
      ])
    })
  })

  test('ignores assemblies without the PluginManifest token', async () => {
    await withProject(async root => {
      await write(join(root, 'ERB', 'A.ERB'), '@A\n\tCALLSHARP CHAT("hi")\n')
      await writeBytes(join(root, 'plugins', 'Helper.dll'), 'MZ\0ChatMethod\0SomeUtilityMethod\0')
      const index = await buildSymbolIndex(root)
      assert.equal(index.pluginDlls, 0)
      assert.equal(index.pluginMethods.size, 0)
      assert.equal(lookup(index, 'CHAT').unresolved, true)
    })
  })
})
