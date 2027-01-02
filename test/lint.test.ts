/**
 * erb-lint tests: string >=/<= semantics and # meta-line position.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { lintWarnings, metaLineIssues, stringCompareSuspects } from '../src/domain/lint/erb-lint.ts'

describe('stringCompareSuspects', () => {
  test('flags a comparison against a string literal', () => {
    const scan = stringCompareSuspects('IF RESULTS >= "abc"\n  PRINTL x\nENDIF\n')
    assert.equal(scan.total, 1)
    assert.equal(scan.rows[0]?.operator, '>=')
    assert.equal(scan.rows[0]?.line, 1)
    assert.match(scan.rows[0]?.snippet ?? '', /RESULTS/)
  })

  test('flags STR: variables and <=', () => {
    const scan = stringCompareSuspects('IF STR:0 <= STR:1\nENDIF\n')
    assert.equal(scan.total, 1)
    assert.equal(scan.rows[0]?.operator, '<=')
  })

  test('flags CASE IS against a literal', () => {
    const scan = stringCompareSuspects('SELECTCASE RESULTS\nCASE IS >= "X"\nENDSELECT\n')
    assert.equal(scan.total, 1)
  })

  test('ignores integer comparisons', () => {
    assert.equal(stringCompareSuspects('IF A >= B\nENDIF\nIF C <= 10\nENDIF\n').total, 0)
  })

  test('ignores comparisons inside string literals and comments', () => {
    const text = 'IF A >= 1\n  PRINTL "if x >= y then"\n  ; IF RESULTS <= "x"\nENDIF\n'
    assert.equal(stringCompareSuspects(text).total, 0)
  })

  test('skips PRINT-family raw text and raw data blocks', () => {
    const text = 'PRINTL A >= B\nPRINTDATA\nIF RESULTS >= "x"\nENDDATA\n'
    assert.equal(stringCompareSuspects(text).total, 0)
  })

  test('flags a call to a builtin that returns STR', () => {
    const scan = stringCompareSuspects('IF CSVNAME(0) >= "A"\nENDIF\n')
    assert.equal(scan.total, 1)
  })

  test('full-width semicolon comment is ignored', () => {
    assert.equal(stringCompareSuspects('；IF RESULTS >= "x"\n').total, 0)
  })
})

describe('metaLineIssues', () => {
  test('accepts meta lines in the function header', () => {
    const text = '@FOO\n#DIM A\n#DIMS B\nPRINTL x\n'
    assert.equal(metaLineIssues(text).total, 0)
  })

  test('accepts global meta lines before the first function', () => {
    const text = '#DIM GLOBAL_A\n@FOO\n#DIM LOCAL_A\nPRINTL x\n'
    assert.equal(metaLineIssues(text).total, 0)
  })

  test('rejects a meta line after a statement', () => {
    const scan = metaLineIssues('@FOO\nPRINTL x\n#DIM A\n')
    assert.equal(scan.total, 1)
    assert.equal(scan.rows[0]?.line, 3)
  })

  test('rejects a meta line after a label', () => {
    const scan = metaLineIssues('@FOO\n$LOOP\n#DIM A\n')
    assert.equal(scan.total, 1)
  })

  test('a new function declaration reopens the header zone', () => {
    assert.equal(metaLineIssues('@FOO\nPRINTL x\n@BAR\n#DIM A\n').total, 0)
  })

  test('comments and blank lines do not break the header zone', () => {
    assert.equal(metaLineIssues('@FOO\n; comment\n\n#DIM A\n').total, 0)
  })

  test('meta lines inside raw data blocks are data, not directives', () => {
    assert.equal(metaLineIssues('@FOO\nPRINTDATA\n#x\nENDDATA\n#DIM A\n').total, 1)
  })
})

describe('lintWarnings (relative worsening)', () => {
  test('warns when an edit adds a string >= suspect', () => {
    const findings = lintWarnings('IF A >= B\n', 'IF A >= B\nIF RESULTS >= "x"\n')
    assert.equal(findings.length, 1)
    assert.equal(findings[0]?.kind, 'string-compare')
    assert.equal(findings[0]?.line, 2)
    assert.match(findings[0]?.message ?? '', /EEv56-anontw/)
  })

  test('stays quiet when the file already had the suspect', () => {
    assert.deepEqual(lintWarnings('IF RESULTS >= "x"\n', 'IF RESULTS >= "x"\nPRINTL 1\n'), [])
  })

  test('warns when an edit adds a misplaced meta line', () => {
    const findings = lintWarnings('@FOO\nPRINTL x\n', '@FOO\nPRINTL x\n#DIM A\n')
    assert.equal(findings.length, 1)
    assert.equal(findings[0]?.kind, 'meta-line')
    assert.match(findings[0]?.message ?? '', /#行只能在函数声明后立刻使用/)
  })

  test('stays quiet when the meta line was already misplaced', () => {
    assert.deepEqual(lintWarnings('@FOO\nPRINTL x\n#DIM A\n', '@FOO\nPRINTL x\n#DIM A\nPRINTL y\n'), [])
  })

  test('an edit that fixes the problem does not warn', () => {
    assert.deepEqual(lintWarnings('@FOO\nPRINTL x\n#DIM A\n', '@FOO\n#DIM A\nPRINTL x\n'), [])
  })
})
