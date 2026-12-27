/**
 * Structure-check tests: only a relative worsening is a warning.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { analyzeStructure, formatStructureWarnings, structureWarnings } from '../src/domain/structure.ts'

describe('analyzeStructure', () => {
  test('counts balanced blocks as zero', () => {
    const report = analyzeStructure('IF A\nENDIF\nFOR I = 0 TO 1\nNEXT\n')
    assert.equal(report.blocks['IF/ENDIF'], 0)
    assert.equal(report.blocks['FOR/NEXT'], 0)
  })

  test('counts an unclosed block as positive and an extra close as negative', () => {
    assert.equal(analyzeStructure('IF A\n').blocks['IF/ENDIF'], 1)
    assert.equal(analyzeStructure('ENDIF\n').blocks['IF/ENDIF'], -1)
  })

  test('ignores block words inside strings and comments', () => {
    const report = analyzeStructure('"IF A"\n; ENDIF\n@SAY "FOR"\n')
    assert.equal(report.blocks['IF/ENDIF'], 0)
    assert.equal(report.blocks['FOR/NEXT'], 0)
  })

  test('does not confuse ELSEIF, SIF or CASE with block openers', () => {
    const report = analyzeStructure('IF A\nELSEIF B\nSIF C\nCASE 1\nENDIF\n')
    assert.equal(report.blocks['IF/ENDIF'], 0)
  })

  test('counts bracket pairs outside strings', () => {
    const report = analyzeStructure('CALL FOO(A, [B])\n"((("\n')
    assert.equal(report.brackets['()'], 0)
    assert.equal(report.brackets['[]'], 0)
  })
})

describe('structureWarnings', () => {
  test('warns when an edit removes a needed ENDIF', () => {
    const warnings = structureWarnings('IF A\nENDIF\n', 'IF A\n')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0]?.kind, 'block')
    assert.match(warnings[0]?.message ?? '', /IF\/ENDIF/)
  })

  test('does not warn when the file was already unbalanced and stayed so', () => {
    assert.deepEqual(structureWarnings('IF A\n', 'IF A\n@SAY 1\n'), [])
  })

  test('warns when an already-unbalanced block gets worse', () => {
    const warnings = structureWarnings('IF A\n', 'IF A\nIF B\n')
    assert.equal(warnings.some(warning => warning.label === 'IF/ENDIF'), true)
  })

  test('does not warn when an edit fixes an imbalance', () => {
    assert.deepEqual(structureWarnings('IF A\n', 'IF A\nENDIF\n'), [])
  })

  test('warns when a bracket gets worse, and ignores strings', () => {
    const warnings = structureWarnings('CALL FOO(A)\n', 'CALL FOO((A)\n')
    assert.equal(warnings.some(warning => warning.kind === 'bracket'), true)
    assert.deepEqual(structureWarnings('"(" \n', '"(" \n'), [])
  })

  test('formats warnings as structure lines', () => {
    const text = formatStructureWarnings(structureWarnings('IF A\nENDIF\n', 'IF A\n'))
    assert.match(text, /^\[structure\]/)
  })
})

describe('engine-shaped counting', () => {
  test('a block word only counts in statement position', () => {
    // `$LOOP` is a label and `PRINTL IF ...` is raw text; neither is a block word.
    const report = analyzeStructure('DO\n$LOOP\nLOOP\nPRINTL IF you go\nPRINTL ENDIF\n')
    assert.equal(report.blocks['DO/LOOP'], 0)
    assert.equal(report.blocks['IF/ENDIF'], 0)
  })

  test('{} is never a bracket pair, so print interpolation and picture art do not count', () => {
    const report = analyzeStructure('PRINTFORML {LOCAL}\nPRINTL {{{ /\\ }}} \nPRINTFORML {FLAG:1}\n')
    assert.deepEqual(Object.keys(report.brackets).sort(), ['()', '[]'])
    assert.equal(report.issues.length, 0)
  })

  test('brackets inside raw print text are literal characters', () => {
    assert.equal(analyzeStructure('PRINTL (^o^)\n').brackets['()'], 0)
    // PRINTV takes an expression, so its brackets are real syntax.
    assert.equal(analyzeStructure('PRINTV (1 + 2\n').brackets['()'], 1)
  })

  test('[SKIPSTART] regions cannot unbalance the counters', () => {
    const text = '[SKIPSTART]\nIF A\n[SKIPEND]\nPRINTL 1\n'
    assert.equal(analyzeStructure(text).blocks['IF/ENDIF'], 0)
  })

  test('a {} continuation block counts as the one statement it becomes', () => {
    const text = '{\nIF A\n}\nENDIF\n'
    assert.equal(analyzeStructure(text).blocks['IF/ENDIF'], 0)
  })

  test(';!; payload is code, so its IF counts', () => {
    assert.equal(analyzeStructure(';!;IF A\n').blocks['IF/ENDIF'], 1)
  })

  test('warns when an edit leaves a {} block unclosed', () => {
    const warnings = structureWarnings('PRINTL 1\n', '{\nPRINTL 1\n')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0]?.kind, 'logical')
    assert.match(warnings[0]?.message ?? '', /续行块/)
  })

  test('warns when an edit leaves a [SKIPSTART] unclosed', () => {
    const warnings = structureWarnings('PRINTL 1\n', '[SKIPSTART]\nPRINTL 1\n')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0]?.label, '[SKIPSTART] 未闭合')
  })

  test('points at the problem the edit added, not the first one of its kind', () => {
    const warnings = structureWarnings('}\n', '}\n}\n')
    assert.equal(warnings.length, 1)
    assert.match(warnings[0]?.message ?? '', /第 2 行/)
  })

  test('does not warn when the unclosed {} block was already there', () => {
    assert.deepEqual(structureWarnings('{\nPRINTL 1\n', '{\nPRINTL 1\nPRINTL 2\n'), [])
  })

  test('does not warn when an edit fixes a {} block', () => {
    assert.deepEqual(structureWarnings('{\nPRINTL 1\n', '{\nPRINTL 1\n}\n'), [])
  })

  test('skips the scan entirely above the size ceiling', () => {
    const huge = 'x'.repeat(8 * 1024 * 1024 + 1)
    assert.deepEqual(structureWarnings('IF A\n', huge), [])
  })
})

describe('block pairing', () => {
  test('reports a balanced-but-crossed nesting that counters cannot see', () => {
    const report = analyzeStructure('IF A\nFOR I = 0 TO 1\nENDIF\nNEXT\n')
    assert.equal(report.blocks['IF/ENDIF'], 0)
    assert.equal(report.blocks['FOR/NEXT'], 0)
    assert.equal(report.mismatches.length, 2)
    assert.equal(report.mismatches[0]?.kind, 'mismatch')
    assert.match(report.mismatches[0]?.message ?? '', /第 3 行的 ENDIF 与第 2 行的 FOR 不配对/)
  })

  test('reports a stray closer with no opener', () => {
    const report = analyzeStructure('@A\nENDIF\n')
    assert.equal(report.mismatches.length, 1)
    assert.equal(report.mismatches[0]?.kind, 'stray')
    assert.match(report.mismatches[0]?.message ?? '', /没有对应的 IF/)
  })

  test('reports an opener left open at the next @function', () => {
    const report = analyzeStructure('@A\nIF X\nPRINTL 1\n@B\nPRINTL 2\n')
    assert.equal(report.mismatches.length, 1)
    assert.equal(report.mismatches[0]?.kind, 'unclosed')
    assert.equal(report.mismatches[0]?.line, 2)
    assert.match(report.mismatches[0]?.message ?? '', /缺少 ENDIF/)
  })

  test('does not treat ELSEIF, CASE, CATCH or raw text as pairing problems', () => {
    const text = [
      '@A',
      'TRYCATCH',
      'IF X',
      'ELSEIF Y',
      'ELSE',
      'ENDIF',
      'CATCH',
      'ENDTRYCATCH',
      'SELECTCASE 1',
      'CASE 1',
      'ENDSELECT',
      'PRINTL ENDIF',
      '; NEXT',
      '',
    ].join('\n')
    assert.deepEqual(analyzeStructure(text).mismatches, [])
  })

  test('warns when an edit introduces a crossed nesting that keeps counters at zero', () => {
    const before = 'IF A\nFOR I = 0 TO 1\nPRINTL 1\nNEXT\nENDIF\n'
    const after = 'IF A\nFOR I = 0 TO 1\nPRINTL 1\nENDIF\nNEXT\n'
    const warnings = structureWarnings(before, after)
    assert.equal(warnings.length, 2)
    assert.equal(warnings.every(warning => warning.kind === 'pair'), true)
    assert.match(warnings[0]?.message ?? '', /不配对/)
  })

  test('does not warn when a pre-existing mismatch only shifts lines', () => {
    assert.deepEqual(structureWarnings('IF A\nENDIF\nNEXT\n', '; header\nIF A\nENDIF\nPRINTL 1\nNEXT\n'), [])
  })

  test('a missing ENDIF yields one block warning, not a duplicate pairing warning', () => {
    const warnings = structureWarnings('@A\nIF A\nENDIF\n', '@A\nIF A\n')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0]?.kind, 'block')
  })

  test('warns when an edit adds a stray closer', () => {
    const warnings = structureWarnings('@A\nPRINTL 1\n', '@A\nPRINTL 1\nENDIF\n')
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0]?.kind, 'block')
  })
})
