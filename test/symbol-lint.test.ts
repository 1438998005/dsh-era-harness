/**
 * Symbol diagnostics tests: duplicate non-event functions, builtin overrides,
 * never-called candidates with the engine-called exclusions.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { symbolDiagnostics } from '../src/domain/symbols/diagnostics.ts'
import { isSystemCalledName } from '../src/domain/symbols/system-calls.ts'
import type { SymbolDefinition, SymbolIndex } from '../src/domain/symbols/types.ts'

function def(name: string, file: string, line: number, kind: SymbolDefinition['kind'] = 'function'): SymbolDefinition {
  return { name, key: name.toUpperCase(), kind, path: `C:/proj/${file}`, file, line, params: [], owner: '' }
}

/** An empty index every test shapes by hand — no filesystem involved. */
function emptyIndex(): SymbolIndex {
  return {
    root: 'C:/proj',
    builtAt: new Date().toISOString(),
    fileCount: 0,
    reReadFiles: 0,
    skippedFiles: 0,
    truncated: false,
    codeLines: 0,
    scanMs: 0,
    functions: new Map(),
    labels: new Map(),
    labelsByName: new Map(),
    macros: new Map(),
    functionRefs: new Map(),
    labelRefs: new Map(),
    formedCalls: 0,
    formedCallFiles: new Set(),
    issues: 0,
    pluginDir: '',
    pluginDlls: 0,
    pluginMethods: new Set(),
  }
}

describe('isSystemCalledName', () => {
  test('event prefix, engine-dispatched names and numbered families', () => {
    assert.equal(isSystemCalledName('EVENTTURNEND'), true)
    assert.equal(isSystemCalledName('show_status'), true)
    assert.equal(isSystemCalledName('COM3'), true)
    assert.equal(isSystemCalledName('COM_ABLE12'), true)
    assert.equal(isSystemCalledName('ABLUP0'), true)
  })

  test('ordinary names are not engine-called', () => {
    assert.equal(isSystemCalledName('COM_VISIT'), false)
    assert.equal(isSystemCalledName('TURNEND'), false)
    assert.equal(isSystemCalledName('SHOW_TIMES'), false)
    assert.equal(isSystemCalledName('ABLE_COM3'), false)
  })
})

describe('symbolDiagnostics', () => {
  test('reports duplicate non-event functions with sites', () => {
    const index = emptyIndex()
    index.functions.set('FOO', [def('FOO', 'ERB/a.erb', 10), def('FOO', 'ERB/b.erb', 20)])
    const report = symbolDiagnostics(index)
    assert.equal(report.duplicates.length, 1)
    assert.equal(report.duplicates[0]?.count, 2)
    assert.match(report.duplicates[0]?.sites ?? '', /ERB\/a\.erb:10/)
    assert.match(report.duplicates[0]?.sites ?? '', /ERB\/b\.erb:20/)
  })

  test('event functions may repeat legally and are not duplicates', () => {
    const index = emptyIndex()
    index.functions.set('EVENTFIRST', [def('EVENTFIRST', 'ERB/a.erb', 1), def('EVENTFIRST', 'ERB/b.erb', 2)])
    assert.equal(symbolDiagnostics(index).duplicates.length, 0)
  })

  test('flags functions that shadow built-in expression functions', () => {
    const index = emptyIndex()
    index.functions.set('ABS', [def('ABS', 'ERB/a.erb', 5)])
    index.functions.set('CSVNAME', [def('CSVNAME', 'ERB/c.erb', 7)])
    // Statement names are legal function names: the engine only guards
    // built-in *expression* function names (CheckUserLabelName).
    index.functions.set('ADDCHARA', [def('ADDCHARA', 'ERB/b.erb', 6)])
    const report = symbolDiagnostics(index)
    assert.equal(report.builtinOverrides.length, 2)
    const abs = report.builtinOverrides.find(row => row.key === 'ABS')
    assert.match(abs?.detail ?? '', /returns INT/)
    assert.match(abs?.detail ?? '', /システム関数の上書きを許可する/)
    assert.equal(report.builtinOverrides.find(row => row.key === 'ADDCHARA'), undefined)
  })

  test('a referenced function is never a never-called candidate', () => {
    const index = emptyIndex()
    index.functions.set('HELPER', [def('HELPER', 'ERB/a.erb', 3)])
    index.functionRefs.set('HELPER', [{ kind: 'call', target: 'HELPER', scope: '', path: 'C:/proj/ERB/b.erb', file: 'ERB/b.erb', line: 8, via: 'CALL' }])
    assert.equal(symbolDiagnostics(index).neverCalled.length, 0)
  })

  test('flags an unreferenced ordinary function', () => {
    const index = emptyIndex()
    index.functions.set('HELPER', [def('HELPER', 'ERB/a.erb', 3)])
    const report = symbolDiagnostics(index)
    assert.equal(report.neverCalled.length, 1)
    assert.equal(report.neverCalled[0]?.file, 'ERB/a.erb')
    assert.equal(report.neverCalled[0]?.line, 3)
  })

  test('excludes engine-called names and expression functions', () => {
    const index = emptyIndex()
    index.functions.set('SHOW_STATUS', [def('SHOW_STATUS', 'ERB/a.erb', 1)])
    index.functions.set('COM3', [def('COM3', 'ERB/a.erb', 2)])
    index.functions.set('EVENTBUY', [def('EVENTBUY', 'ERB/a.erb', 3)])
    index.functions.set('CALCF', [def('CALCF', 'ERB/a.erb', 4, 'expression-function')])
    assert.equal(symbolDiagnostics(index).neverCalled.length, 0)
  })

  test('a CALLFORM file silences never-called for everything it defines', () => {
    const index = emptyIndex()
    index.functions.set('HELPER', [def('HELPER', 'ERB/dyn.erb', 7)])
    index.formedCallFiles.add('ERB/dyn.erb')
    const report = symbolDiagnostics(index)
    assert.equal(report.neverCalled.length, 0)
  })

  test('respects the per-list limit and reports truncation', () => {
    const index = emptyIndex()
    for (let n = 0; n < 5; n += 1) {
      index.functions.set(`HELPER${n}`, [def(`HELPER${n}`, 'ERB/a.erb', n + 1)])
    }
    const report = symbolDiagnostics(index, 3)
    assert.equal(report.neverCalled.length, 3)
    assert.equal(report.truncated, true)
  })

  test('a clean index reports nothing', () => {
    const index = emptyIndex()
    index.functions.set('MAIN', [def('MAIN', 'ERB/main.erb', 1)])
    index.functionRefs.set('MAIN', [{ kind: 'jump', target: 'MAIN', scope: '', path: 'C:/proj/ERB/x.erb', file: 'ERB/x.erb', line: 2, via: 'JUMP' }])
    const report = symbolDiagnostics(index)
    assert.deepEqual(report.duplicates, [])
    assert.deepEqual(report.builtinOverrides, [])
    assert.deepEqual(report.neverCalled, [])
    assert.equal(report.truncated, false)
  })
})
