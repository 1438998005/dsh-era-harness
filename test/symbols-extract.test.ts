/**
 * Symbol extraction tests.
 *
 * The cases are chosen from the two failure modes the reference corpus exposed:
 * non-ASCII function names (29,669 of 120,032) and `#FUNCTION` being an
 * attribute rather than a declaration. Everything else guards the boundary
 * between "this is a call" and "this is text".
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { extractFileSymbols } from '../src/domain/symbols/extract.ts'
import type { FileSymbols } from '../src/domain/symbols/types.ts'

/**
 * Extract one fixture text.
 * @param text - ERB source.
 * @returns the extracted symbols.
 */
function extract(text: string): FileSymbols {
  return extractFileSymbols(text, { path: '/proj/ERB/A.ERB', relative: 'ERB/A.ERB' })
}

/**
 * Case-folded targets of every reference of one kind.
 * @param symbols - extraction result.
 * @param kind - reference kind.
 * @returns the targets, in source order.
 */
function targets(symbols: FileSymbols, kind: string): string[] {
  return symbols.references.filter(reference => reference.kind === kind).map(reference => reference.target)
}

describe('extractFileSymbols — definitions', () => {
  test('reads a function label and its parameter list', () => {
    const symbols = extract('@GREET(ARG:0, ARGS)\n\tPRINTL hi\n')
    assert.equal(symbols.functions.length, 1)
    const definition = symbols.functions[0]!
    assert.equal(definition.name, 'GREET')
    assert.equal(definition.key, 'GREET')
    assert.equal(definition.kind, 'function')
    assert.equal(definition.line, 1)
    assert.deepEqual(definition.params, ['ARG:0', 'ARGS'])
  })

  test('keeps Japanese function names intact', () => {
    // The reference corpus has `@SET_MOB_COMBINATION_鴉天狗`; an ASCII-only
    // identifier class collapses 71 distinct functions into one bogus symbol.
    const symbols = extract('@あいさつ(ARG)\n\tRETURN\n')
    assert.equal(symbols.functions.length, 1)
    assert.equal(symbols.functions[0]!.name, 'あいさつ')
  })

  test('treats #FUNCTION as an attribute of the label above it', () => {
    const symbols = extract('@DOUBLE(X)\n#FUNCTION\n\tRETURNF X * 2\n')
    assert.equal(symbols.functions[0]!.kind, 'expression-function')
  })

  test('treats #FUNCTIONS as the string-returning attribute', () => {
    const symbols = extract('@NAME_OF(X)\n#FUNCTIONS\n\tRETURNF "x"\n')
    assert.equal(symbols.functions[0]!.kind, 'expression-string-function')
  })

  test('applies an attribute written before the label', () => {
    const symbols = extract('#FUNCTION\n@DOUBLE(X)\n\tRETURNF X * 2\n')
    assert.equal(symbols.functions[0]!.kind, 'expression-function')
  })

  test('does not let an attribute leak onto the next function', () => {
    const symbols = extract('@A\n#FUNCTION\n\tRETURNF 1\n@B\n\tRETURN\n')
    assert.equal(symbols.functions[0]!.kind, 'expression-function')
    assert.equal(symbols.functions[1]!.kind, 'function')
  })

  test('records a label with its owning function', () => {
    const symbols = extract('@LOOPY\n$AGAIN\n\tGOTO AGAIN\n')
    assert.equal(symbols.labels.length, 1)
    assert.equal(symbols.labels[0]!.key, 'AGAIN')
    assert.equal(symbols.labels[0]!.owner, 'LOOPY')
  })

  test('records #DEFINE as a macro', () => {
    const symbols = extract('#DEFINE MAX_LEVEL 99\n')
    assert.equal(symbols.macros.length, 1)
    assert.equal(symbols.macros[0]!.key, 'MAX_LEVEL')
  })

  test('ignores definitions inside [SKIPSTART]', () => {
    const symbols = extract('[SKIPSTART]\n@DEAD\n$DEADLABEL\n[SKIPEND]\n@LIVE\n')
    assert.deepEqual(symbols.functions.map(definition => definition.key), ['LIVE'])
    assert.equal(symbols.labels.length, 0)
  })
})

describe('extractFileSymbols — references', () => {
  test('records CALL, JUMP and GOTO with their statement', () => {
    const symbols = extract('@A\n\tCALL B\n\tJUMP C\n$L\n\tGOTO L\n')
    assert.deepEqual(targets(symbols, 'call'), ['B'])
    assert.deepEqual(targets(symbols, 'jump'), ['C'])
    assert.deepEqual(targets(symbols, 'goto'), ['L'])
    assert.equal(symbols.references.find(reference => reference.kind === 'call')?.via, 'CALL')
  })

  test('scopes a GOTO to its own function', () => {
    const symbols = extract('@A\n$DONE\n\tGOTO DONE\n@B\n$DONE\n\tGOTO DONE\n')
    const gotos = symbols.references.filter(reference => reference.kind === 'goto')
    assert.deepEqual(gotos.map(reference => reference.scope), ['A', 'B'])
  })

  test('does not double-count a parenthesised CALL as an expression call', () => {
    const symbols = extract('@A\n\tCALL B(1, 2)\n')
    assert.deepEqual(targets(symbols, 'call'), ['B'])
    assert.deepEqual(targets(symbols, 'expression'), [])
  })

  test('records calls made inside the arguments of a CALL', () => {
    const symbols = extract('@A\n\tCALL B(C(1))\n')
    assert.deepEqual(targets(symbols, 'call'), ['B'])
    assert.deepEqual(targets(symbols, 'expression'), ['C'])
  })

  test('records an expression call on an assignment', () => {
    const symbols = extract('@A\n\tLOCAL = DOUBLE(1) + 1\n')
    assert.deepEqual(targets(symbols, 'expression'), ['DOUBLE'])
  })

  test('counts a formed target instead of inventing a name', () => {
    const symbols = extract('@A\n\tCALLFORM B{X}\n\tTRYCALLFORM C{X}\n')
    assert.equal(symbols.formedCalls, 2)
    assert.deepEqual(targets(symbols, 'call'), [])
  })

  test('records CALLSHARP as a sharp reference, not a call', () => {
    const symbols = extract('@A\n\tCALLSHARP CHAT("hi", HELPER(1))\n')
    assert.deepEqual(targets(symbols, 'sharp'), ['CHAT'])
    assert.deepEqual(targets(symbols, 'call'), [])
    assert.equal(symbols.references.find(reference => reference.kind === 'sharp')?.via, 'CALLSHARP')
    // The argument list is still an expression: HELPER(1) is recorded as a call candidate.
    assert.deepEqual(targets(symbols, 'expression'), ['HELPER'])
  })

  test('ignores text inside a raw print statement', () => {
    const symbols = extract('@A\n\tPRINTL B(1)\n\tPRINTFORML C(2)\n')
    assert.deepEqual(targets(symbols, 'expression'), [])
  })

  test('still reads an expression print statement', () => {
    const symbols = extract('@A\n\tPRINTV B(1)\n\tPRINTSL C(2)\n')
    assert.deepEqual(targets(symbols, 'expression'), ['B', 'C'])
  })

  test('ignores everything inside a PRINTDATA block', () => {
    const symbols = extract('@A\n\tPRINTDATA\n\t\tDATA B(1)\n\t\tDATA C(2)\n\tENDDATA\n')
    assert.deepEqual(targets(symbols, 'expression'), [])
  })

  test('ignores calls inside string literals and comments', () => {
    const symbols = extract('@A\n\tPRINTS "B(1)"\n\t; CALL C\n')
    assert.deepEqual(targets(symbols, 'expression'), [])
    assert.deepEqual(targets(symbols, 'call'), [])
  })

  test('keeps a ;!; payload as code', () => {
    const symbols = extract('@A\n;!;CALL B\n')
    assert.deepEqual(targets(symbols, 'call'), ['B'])
  })

  test('blanks [[name]] so the rename macro never looks like a call', () => {
    const symbols = extract('@A\n\tPRINTV [[千百合]]\n\tLOCAL = [[千百合]] + 1\n')
    assert.deepEqual(targets(symbols, 'expression'), [])
  })

  test('finds a call in a #DIM initialiser', () => {
    const symbols = extract('@A\n#DIM L = B(1)\n')
    assert.deepEqual(targets(symbols, 'expression'), ['B'])
  })

  test('folds a {} continuation block into one logical line', () => {
    // The engine numbers a folded line from its `{`, so the definition is
    // reported at line 1 even though the label sits on line 2. Same convention
    // the engine uses when it reports an error in a continuation block.
    const symbols = extract('{\n@FOLDED\n}\n')
    assert.equal(symbols.functions.length, 1)
    assert.equal(symbols.functions[0]!.name, 'FOLDED')
    assert.equal(symbols.functions[0]!.line, 1)
  })
})
