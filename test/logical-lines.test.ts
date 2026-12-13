/**
 * Logical-line reader tests: the `{}` continuation blocks and the
 * `[SKIPSTART]` / `[IF]` preprocessor, i.e. what the engine sees before parsing.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { scanLogicalLines, splitPhysicalLines } from '../src/domain/logical-lines.ts'

describe('splitPhysicalLines', () => {
  test('splits CR, LF and CRLF like .NET ReadAllLines', () => {
    assert.deepEqual(splitPhysicalLines('a\nb\rc\r\nd'), ['a', 'b', 'c', 'd'])
  })

  test('a trailing newline does not add an empty line', () => {
    assert.deepEqual(splitPhysicalLines('a\n'), ['a'])
    assert.deepEqual(splitPhysicalLines(''), [])
  })
})

describe('scanLogicalLines', () => {
  test('classifies #, @, $ and code lines', () => {
    const { lines } = scanLogicalLines('#DIM A\n@FUNC\n$LABEL\nPRINTL 1\n')
    assert.deepEqual(lines.map(line => line.kind), ['sharp', 'function-label', 'goto-label', 'code'])
  })

  test('drops blank lines and ; comments', () => {
    const { lines } = scanLogicalLines('   \n; comment\n\t\nPRINTL 1\n')
    assert.deepEqual(lines.map(line => line.content), ['PRINTL 1'])
  })

  test(';!; and ;^; are not comments: the rest of the line is code', () => {
    const { lines } = scanLogicalLines(';!;IF A\n;^;ENDIF\n')
    assert.deepEqual(lines.map(line => line.content), ['IF A', 'ENDIF'])
  })

  test('U+3000 counts as indentation by default and stops being blank when disabled', () => {
    const on = scanLogicalLines('\u3000PRINTL 1\n')
    assert.deepEqual(on.lines.map(line => line.content), ['PRINTL 1'])
    const off = scanLogicalLines('\u3000PRINTL 1\n', { allowFullWidthSpace: false })
    assert.equal(off.lines[0]?.content.startsWith('\u3000'), true)
  })

  test('folds a {} continuation block into one logical line', () => {
    const { lines, issues } = scanLogicalLines('{\nPRINTL 1\nPRINTL 2\n}\n')
    assert.deepEqual(issues, [])
    assert.equal(lines.length, 1)
    assert.equal(lines[0]?.content, 'PRINTL 1 PRINTL 2')
    assert.equal(lines[0]?.startLine, 1)
    assert.equal(lines[0]?.endLine, 4)
  })

  test('reports an unclosed { block and keeps what it read', () => {
    const { lines, issues } = scanLogicalLines('{\nPRINTL 1\n')
    assert.equal(issues[0]?.kind, 'unclosed-brace')
    assert.equal(issues[0]?.line, 1)
    assert.equal(lines[0]?.content, 'PRINTL 1')
  })

  test('reports a stray } and a { that shares its line with text', () => {
    assert.equal(scanLogicalLines('}\n').issues[0]?.kind, 'stray-brace')
    assert.equal(scanLogicalLines('{ PRINTL 1\n').issues[0]?.kind, 'brace-with-text')
  })

  test('reports a nested { inside a continuation block', () => {
    const { issues } = scanLogicalLines('{\n{\nPRINTL 1\n}\n')
    assert.equal(issues.some(issue => issue.kind === 'nested-brace'), true)
  })

  test('drops [SKIPSTART] regions', () => {
    const { lines, issues } = scanLogicalLines('[SKIPSTART]\nIF A\n[SKIPEND]\nPRINTL 1\n')
    assert.deepEqual(lines.map(line => line.content), ['PRINTL 1'])
    assert.deepEqual(issues, [])
  })

  test('reports a [SKIPSTART] that never closes, so a truncated read is visible', () => {
    const { lines, issues } = scanLogicalLines('[SKIPSTART]\nPRINTL 1\nPRINTL 2\n')
    assert.deepEqual(lines, [])
    assert.equal(issues[0]?.kind, 'unclosed-preprocessor')
    assert.equal(issues[0]?.line, 1)
  })

  test('drops [IF_DEBUG] regions (debugMode is always false)', () => {
    const { lines } = scanLogicalLines('[IF_DEBUG]\nPRINTL 1\n[ENDIF]\nPRINTL 2\n')
    assert.deepEqual(lines.map(line => line.content), ['PRINTL 2'])
  })

  test('without a macro table both [IF] branches stay live', () => {
    const { lines } = scanLogicalLines('[IF X]\nA = 1\n[ELSE]\nB = 2\n[ENDIF]\nC = 3\n')
    assert.deepEqual(lines.map(line => line.content), ['A = 1', 'B = 2', 'C = 3'])
  })

  test('with a macro table [IF]/[ELSE] pick the live branch', () => {
    const defined = scanLogicalLines('[IF X]\nA = 1\n[ELSE]\nB = 2\n[ENDIF]\nC = 3\n', { macros: new Set(['X']) })
    assert.deepEqual(defined.lines.map(line => line.content), ['A = 1', 'C = 3'])
    const undefinedMacro = scanLogicalLines('[IF X]\nA = 1\n[ELSE]\nB = 2\n[ENDIF]\nC = 3\n', { macros: new Set() })
    assert.deepEqual(undefinedMacro.lines.map(line => line.content), ['B = 2', 'C = 3'])
  })

  test('[[name]] is rename syntax, not a preprocessor line', () => {
    const { lines } = scanLogicalLines('CFLAG:[[夢子]] = 1\n')
    assert.equal(lines.length, 1)
    assert.equal(lines[0]?.kind, 'code')
  })
})
