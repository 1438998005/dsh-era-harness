import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import {
  baselineKey,
  baselinePath,
  buildBaseline,
  DIAGNOSTIC_CAP,
  diffBaseline,
  formatBaselineSummary,
  loadBaseline,
  newSevereCount,
  resolveBaselineDir,
  saveBaseline,
} from '../src/domain/engine/baseline.ts'
import { parseLog } from '../src/domain/log/parser.ts'

function makeLog(lines: string[]): string {
  return `# 环境信息
Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2

# 日志

${lines.join('\n')}
`
}

function warning(level: number, file: string, line: number, message: string): string {
  return `警告Lv${level}:${file}:第${line}行:${message}`
}

function parsed(lines: string[]) {
  return parseLog(makeLog(lines))
}

function capParsed() {
  return {
    diagnostics: Array.from({ length: DIAGNOSTIC_CAP }, () => ({
      kind: 'other' as const,
      severity: 2 as const,
      file: 'ERB\\A.ERB',
      line: 1,
      message: '无法解析的标识符"CAP"',
      sourceLines: [],
      raw: '',
    })),
  }
}

const CONTEXT = {
  gameRoot: 'C:\\game',
  engineFile: 'Emuera.exe',
  engineVersion: '1824+v24',
}

describe('buildBaseline', () => {
  test('aggregates duplicate diagnostics by kind, severity, file and message', () => {
    const log = parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
      warning(1, 'ERB\\B.ERB', 5, '无法解析的标识符"BAR"'),
    ])
    const baseline = buildBaseline(log, CONTEXT)

    assert.equal(baseline.version, 1)
    assert.equal(baseline.engineFile, 'Emuera.exe')
    assert.equal(baseline.entries.length, 2)
    const foo = baseline.entries.find(entry => entry.message.includes('FOO'))
    assert.equal(foo?.count, 2)
    assert.equal(foo?.file, 'ERB/A.ERB')
  })

  test('normalizes copy-root paths inside messages so duplicate definitions stay stable', () => {
    const build = (root: string) => parsed([
      warning(1, `${root}\\ERB\\A.ERB`, 12, `函数"@X"已经被定义过(${root}\\ERB\\B.ERB的121行)`),
    ])
    const before = buildBaseline(build('C:\\Temp\\dsh-era-selftest-aaa'), {
      ...CONTEXT,
      sourceRoot: 'C:\\Temp\\dsh-era-selftest-aaa',
    })
    assert.match(String(before.entries[0]?.message), /<root>/)
    assert.ok(!String(before.entries[0]?.message).includes('dsh-era-selftest-aaa'))

    const diff = diffBaseline(
      build('C:\\Temp\\dsh-era-selftest-bbb'),
      before,
      CONTEXT.gameRoot,
      'C:\\Temp\\dsh-era-selftest-bbb',
    )
    assert.equal(diff.newCount, 0)
    assert.equal(diff.removedCount, 0)
  })

  test('strips an isolated-copy source root from absolute diagnostic paths', () => {
    const log = parsed([
      warning(2, 'C:\\Temp\\dsh-era-selftest-abc\\ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
    ])
    const baseline = buildBaseline(log, {
      ...CONTEXT,
      sourceRoot: 'C:\\Temp\\dsh-era-selftest-abc',
    })

    assert.equal(baseline.entries[0]?.file, 'ERB/A.ERB')

    const after = parsed([
      warning(2, 'C:\\Temp\\dsh-era-selftest-xyz\\ERB\\A.ERB', 99, '无法解析的标识符"FOO"'),
    ])
    const diff = diffBaseline(after, baseline, CONTEXT.gameRoot, 'C:\\Temp\\dsh-era-selftest-xyz')
    assert.equal(diff.newCount, 0)
    assert.equal(diff.unchangedCount, 1)
  })
})

describe('diffBaseline', () => {
  test('ignores line-number changes but keeps duplicate counts', () => {
    const before = buildBaseline(parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
    ]), CONTEXT)
    const after = parsed([
      warning(2, 'ERB\\A.ERB', 99, '无法解析的标识符"FOO"'),
      warning(2, 'ERB\\A.ERB', 100, '无法解析的标识符"FOO"'),
    ])
    const diff = diffBaseline(after, before, CONTEXT.gameRoot)

    assert.equal(diff.newCount, 1)
    assert.equal(diff.removedCount, 0)
    assert.equal(diff.unchangedCount, 1)
    assert.equal(diff.newDiagnostics[0]?.line, 99)
  })

  test('reports new and removed diagnostics separately', () => {
    const before = buildBaseline(parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"OLD"'),
    ]), CONTEXT)
    const after = parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"NEW"'),
    ])
    const diff = diffBaseline(after, before, CONTEXT.gameRoot)

    assert.equal(diff.newCount, 1)
    assert.equal(diff.removedCount, 1)
    assert.equal(diff.newDiagnostics[0]?.message, '无法解析的标识符"NEW"')
    assert.equal(diff.removedDiagnostics[0]?.message, '无法解析的标识符"OLD"')
  })

  test('treats a severity change as a different diagnostic', () => {
    const before = buildBaseline(parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
    ]), CONTEXT)
    const after = parsed([
      warning(3, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
    ])
    const diff = diffBaseline(after, before, CONTEXT.gameRoot)

    assert.equal(diff.newCount, 1)
    assert.equal(diff.removedCount, 1)
  })

  test('counts new severe diagnostics according to the policy', () => {
    const before = buildBaseline(parsed([]), CONTEXT)
    const after = parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
      warning(3, 'ERB\\A.ERB', 13, '其他警告'),
    ])
    const diff = diffBaseline(after, before, CONTEXT.gameRoot)

    assert.equal(diff.newCount, 2)
    assert.equal(newSevereCount(diff, 'severe'), 1)
    assert.equal(newSevereCount(diff, 'any'), 2)
    assert.equal(newSevereCount(diff, 'none'), 0)
  })

  test('marks a baseline and comparison as truncated at the engine warning cap', () => {
    const baseline = buildBaseline(capParsed(), CONTEXT)
    assert.equal(baseline.truncated, true)
    assert.equal(baseline.entries[0]?.count, DIAGNOSTIC_CAP)

    const diff = diffBaseline(parsed([]), baseline, CONTEXT.gameRoot)
    assert.equal(diff.truncated, true)
    assert.match(formatBaselineSummary(diff), new RegExp(`${DIAGNOSTIC_CAP} 上限`))
  })

  test('does not mark a complete console dump as truncated just because it exceeds the cap', () => {
    const baseline = buildBaseline(capParsed(), { ...CONTEXT, full: true })
    assert.equal(baseline.truncated, undefined)
    assert.equal(baseline.entries[0]?.count, DIAGNOSTIC_CAP)

    const diff = diffBaseline(parsed([]), baseline, CONTEXT.gameRoot, CONTEXT.gameRoot, true)
    assert.equal(diff.truncated, undefined)
    assert.doesNotMatch(formatBaselineSummary(diff), new RegExp(`${DIAGNOSTIC_CAP} 上限`))
  })
})

describe('baseline persistence', () => {
  test('round-trips and compares a saved baseline', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'era-baseline-'))
    const path = join(dir, 'baseline.json')
    const data = buildBaseline(parsed([
      warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"'),
    ]), CONTEXT)
    await saveBaseline(path, data)
    const loaded = await loadBaseline(path)

    assert.equal(loaded.error, undefined)
    assert.equal(loaded.data?.entries.length, 1)
    const diff = diffBaseline(parsed([warning(2, 'ERB\\A.ERB', 12, '无法解析的标识符"FOO"')]), loaded.data!, CONTEXT.gameRoot)
    assert.equal(diff.newCount, 0)
    assert.equal(diff.unchangedCount, 1)
  })

  test('treats a missing baseline as absent and a corrupt one as an error', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'era-baseline-'))
    const missing = await loadBaseline(join(dir, 'missing.json'))
    assert.equal(missing.data, undefined)
    assert.equal(missing.error, undefined)

    const corruptPath = join(dir, 'corrupt.json')
    await writeFile(corruptPath, '{not json', 'utf8')
    const corrupt = await loadBaseline(corruptPath)
    assert.equal(corrupt.data, undefined)
    assert.match(String(corrupt.error), /解析基线失败/)
  })
})

describe('baseline paths', () => {
  test('uses a stable key and a default directory outside the project', () => {
    const first = baselineKey('C:\\Game', 'Emuera.exe')
    const second = baselineKey('c:\\game', 'emuera.exe')
    assert.equal(first, second)
    assert.match(first, /^[0-9a-f]{16}\.json$/)
    assert.equal(resolveBaselineDir(''), join(homedir(), '.dsh-era-harness', 'baselines'))
    assert.equal(resolveBaselineDir('D:\\baselines'), 'D:\\baselines')
    assert.equal(baselinePath('D:\\baselines', 'C:\\Game', 'Emuera.exe'), join('D:\\baselines', first))
    const scoped = baselineKey('C:\\Game', 'Emuera.exe', 'exclude:archive')
    assert.notEqual(scoped, first)
    assert.equal(baselinePath('D:\\baselines', 'C:\\Game', 'Emuera.exe', 'exclude:archive'), join('D:\\baselines', scoped))
  })

  test('formats a compact summary', () => {
    const before = buildBaseline(parsed([]), CONTEXT)
    const diff = diffBaseline(parsed([warning(2, 'ERB\\A.ERB', 1, '无法解析的标识符"FOO"')]), before, CONTEXT.gameRoot)
    const text = formatBaselineSummary(diff)
    assert.match(text, /新增 1/)
    assert.match(text, /未变 0/)
  })
})
