import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseEngineInfo } from '../src/domain/log/engine.ts'
import { parseLog } from '../src/domain/log/parser.ts'
import { classify, summarizeDiagnostics } from '../src/domain/log/taxonomy.ts'
import { diagnoseLog, formatLogReport } from '../src/tools/log.ts'

/**
 * Synthetic log built only from engine message wording. No game text, no
 * dialogue — real logs must never be copied into this repository.
 */
const LOG = '\uFEFF# 环境信息\n'
  + 'Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2\n'
  + '\n'
  + '# 变体\n'
  + 'eraTW 0.00\n'
  + '\n'
  + '# 日志\n'
  + '\n'
  + '读取_HEADER.csv中……\n'
  + 'Now Loading...\n'
  + '警告Lv1:ERB\\SAMPLE.ERB:第12行:无法解析的标识符"FOO"\n'
  + 'PRINTV FOO\n'
  + '警告Lv2:ERB\\SAMPLE.ERB:第13行:无法解析的标识符"FOO"\n'
  + '警告Lv2:ERB\\SAMPLE.ERB:第40行:%%中的表达式结果不是字符串\n'
  + '已记录 1234 个文件到懒加载索引表中\n'
  + '已修改的文件：3\n'
  + '未修改的文件：1200\n'
  + '文件读取完成。耗时：1.5 秒\n'
  + '字典加载完毕 用时120毫秒\n'
  + 'BODY_SENTINEL\n'
  + '发生了预期以外的错误:Emuera.NET v24\n'
  + 'MinorShift.Emuera.Runtime.Utils.CodeEE:意料之外的行连接结束符号"}"\n'
  + 'detail line\n'
  + 'Emuera停止运行\n'

const FACTS = { encoding: 'utf-8-bom', bom: true, bytes: 999, truncated: false }

describe('parseEngineInfo', () => {
  it('splits a SkiaSharp version line', () => {
    const info = parseEngineInfo('Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2')
    assert.equal(info?.flavor, 'skia')
    assert.equal(info?.base, '1824')
    assert.equal(info?.runtime, 'v24')
    assert.equal(info?.em, 'v18')
    assert.equal(info?.ee, 'v56')
    assert.equal(info?.skia, 'v17.2')
  })

  it('ignores a non-Emuera line', () => {
    assert.equal(parseEngineInfo('Now Loading...'), null)
  })

  it('keeps an unrecognised Emuera line as unknown', () => {
    const info = parseEngineInfo('Emuera.NET something else')
    assert.equal(info?.flavor, 'unknown')
    assert.equal(info?.base, undefined)
  })
})

describe('classify', () => {
  it('extracts the identifier', () => {
    assert.deepEqual(classify('无法解析的标识符"FOO"'), { kind: 'unresolved-identifier', identifier: 'FOO' })
  })

  it('extracts function and argument index', () => {
    const got = classify('不能将"@FUNC"的第2个参数解释为整数')
    assert.equal(got.kind, 'arg-type-mismatch')
    assert.equal(got.functionName, '@FUNC')
    assert.equal(got.argIndex, 2)
  })

  it('knows the two eraTW dominant messages', () => {
    assert.equal(classify('%%中的表达式结果不是字符串').kind, 'percent-expr-not-string')
    assert.equal(classify('case的议论型selectcase一致吗').kind, 'case-outside-selectcase')
  })

  it('falls back to other', () => {
    assert.equal(classify('something new').kind, 'other')
  })
})

describe('parseLog', () => {
  const parsed = parseLog(LOG)

  it('reads the engine header past the BOM', () => {
    assert.equal(parsed.engine?.base, '1824')
    assert.equal(parsed.engine?.skia, 'v17.2')
  })

  it('reads the variant line', () => {
    assert.deepEqual(parsed.variant, { name: 'eraTW', version: '0.00' })
  })

  it('collects diagnostics with their source snippet', () => {
    assert.equal(parsed.diagnostics.length, 3)
    assert.equal(parsed.diagnostics[0]?.kind, 'unresolved-identifier')
    assert.equal(parsed.diagnostics[0]?.line, 12)
    assert.deepEqual(parsed.diagnostics[0]?.sourceLines, ['PRINTV FOO'])
    assert.deepEqual(parsed.diagnostics[1]?.sourceLines, [])
  })

  it('reads the load-time session facts', () => {
    assert.deepEqual(parsed.session, {
      lazyIndexCount: 1234,
      modifiedFileCount: 3,
      unmodifiedFileCount: 1200,
      loadSeconds: 1.5,
      dictLoadMs: 120,
    })
  })

  it('counts body lines instead of keeping them', () => {
    assert.equal(parsed.outputLineCount, 3)
    assert.equal('outputLines' in parsed, false)
  })

  it('extracts the fatal block', () => {
    assert.equal(parsed.fatalError?.engine, 'Emuera.NET v24')
    assert.equal(parsed.fatalError?.exceptionClass, 'MinorShift.Emuera.Runtime.Utils.CodeEE')
    assert.equal(parsed.fatalError?.exceptionMessage, '意料之外的行连接结束符号"}"')
    assert.equal(parsed.fatalError?.detailLines.length, 1)
  })

  it('parses a headerless diagnostics-only file', () => {
    const plain = parseLog('警告Lv2:a.ERB:第1行:%%中的表达式结果不是字符串\n')
    assert.equal(plain.engine, null)
    assert.equal(plain.variant, null)
    assert.equal(plain.diagnostics.length, 1)
    assert.equal(plain.outputLineCount, 0)
  })
})

describe('summarizeDiagnostics', () => {
  it('ranks identifiers by frequency', () => {
    const summary = summarizeDiagnostics(parseLog(LOG).diagnostics)
    assert.equal(summary.total, 3)
    assert.deepEqual(summary.byKind, { 'unresolved-identifier': 2, 'percent-expr-not-string': 1 })
    assert.deepEqual(summary.bySeverity, { '1': 1, '2': 2 })
    assert.deepEqual(summary.byIdentifier, [{ identifier: 'FOO', count: 2 }])
    assert.deepEqual(summary.byFile, [{ file: 'ERB\\SAMPLE.ERB', count: 3 }])
  })
})

describe('diagnoseLog', () => {
  it('caps the listed diagnostics and says how many are left', () => {
    const report = diagnoseLog('C:\\logs\\Analysis.log', LOG, FACTS, 1, true)
    assert.equal(report.diagnosticCount, 3)
    assert.equal(report.returnedCount, 1)
    assert.equal(report.moreDiagnostics, true)
    assert.equal(report.diagnostics[0]?.snippet.length, 1)
  })

  it('drops snippets when asked', () => {
    const report = diagnoseLog('C:\\logs\\Analysis.log', LOG, FACTS, 20, false)
    assert.deepEqual(report.diagnostics[0]?.snippet, [])
  })

  it('bounds the fatal detail block as well as the rendered page', () => {
    const details = Array.from({ length: 30 }, (_, index) => `detail ${index} ${'x'.repeat(300)}`)
    const fatalLog = '\uFEFF# 环境信息\n'
      + 'Emuera.NET v24\n'
      + '\n发生了预期以外的错误:Emuera.NET v24\n'
      + 'MinorShift.Emuera.Runtime.Utils.CodeEE:boom\n'
      + `${details.join('\n')}\nEmuera停止运行\n`
    const report = diagnoseLog('C:\\logs\\fatal.log', fatalLog, FACTS, 20, false)
    assert.equal(report.fatal?.detailLines.length, 20)
    assert.equal(report.fatal?.detailLines[1]?.length, 241)
    const text = formatLogReport(report)
    assert.equal(text.includes('detail 25'), false)
  })
})

describe('formatLogReport', () => {
  const report = diagnoseLog('C:\\logs\\Analysis.log', LOG, FACTS, 20, true)
  const text = formatLogReport(report)

  it('leads with the file and counts', () => {
    assert.match(text.split('\n')[0] ?? '', /utf-8-bom \(BOM\), 999 bytes, 3 diagnostics/)
    assert.match(text, /engine Emuera\.NET SkiaSharp 1824\+v24\+EMv18\+EEv56\+Skiav17\.2/)
    assert.match(text, /variant eraTW 0\.00/)
  })

  it('summarises kinds, severities and identifiers', () => {
    assert.match(text, /kinds: unresolved-identifier×2, percent-expr-not-string×1/)
    assert.match(text, /severity: Lv1×1, Lv2×2/)
    assert.match(text, /identifiers: FOO×2/)
    assert.match(text, /files: ERB\\SAMPLE\.ERB×3/)
  })

  it('never prints body text', () => {
    assert.equal(text.includes('BODY_SENTINEL'), false)
    assert.equal(text.includes('读取_HEADER'), false)
    assert.match(text, /3 body lines omitted/)
  })

  it('flags truncation', () => {
    const truncated = formatLogReport(
      diagnoseLog('C:\\logs\\Analysis.log', LOG, { ...FACTS, truncated: true }, 20, false),
    )
    assert.match(truncated.split('\n')[0] ?? '', /TRUNCATED/)
  })
})
