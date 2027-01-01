/**
 * Built-in name table tests (vendored metadata from emuera-lsp, MIT).
 *
 * The table is a fallback for names the doc snapshot does not cover: it answers
 * "is this an engine built-in, and what is its arity" without pretending to be
 * documentation.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUILTIN_FUNCTIONS,
  BUILTIN_FUNCTION_COUNT,
  BUILTIN_STATEMENTS,
  BUILTIN_STATEMENT_COUNT,
  describeBuiltin,
  findBuiltin,
} from '../src/domain/reference/builtins.ts'
import { REFERENCE_ENTRIES } from '../src/domain/reference/data/index.ts'
import { findReference } from '../src/domain/reference/query.ts'
import { formatReferenceCatalog } from '../src/tools/reference.ts'

test('builtin table is populated from the emuera-lsp dump', () => {
  assert.equal(BUILTIN_FUNCTION_COUNT, 331)
  assert.equal(BUILTIN_STATEMENT_COUNT, 315)
  assert.equal(Object.keys(BUILTIN_FUNCTIONS).length, BUILTIN_FUNCTION_COUNT)
  assert.equal(Object.keys(BUILTIN_STATEMENTS).length, BUILTIN_STATEMENT_COUNT)
  for (const name of Object.keys(BUILTIN_FUNCTIONS)) assert.match(name, /^[A-Z0-9_]+$/)
  for (const name of Object.keys(BUILTIN_STATEMENTS)) assert.match(name, /^[A-Z0-9_]+$/)
})

test('findBuiltin is case-insensitive and drops #/@ prefixes', () => {
  const abs = findBuiltin('#abs')
  assert.deepEqual(abs, { kind: 'function', name: 'ABS', returnType: 'INT', minArgs: 1, maxArgs: 1 })
  assert.match(describeBuiltin(abs!), /返回 INT，1 个参数/)

  const variadic = findBuiltin('groupmatch')
  assert.equal(variadic?.kind, 'function')
  assert.equal(variadic?.maxArgs, -1)
  assert.match(describeBuiltin(variadic!), /至少 2 个参数（可变参数）/)

  const alias = findBuiltin('ADDSPCHARA')
  assert.deepEqual(alias, { kind: 'statement', name: 'ADDSPCHARA', canonical: 'ADDCHARA' })
  assert.match(describeBuiltin(alias!), /规范名 ADDCHARA/)

  const plain = findBuiltin('ENDIF')
  assert.deepEqual(plain, { kind: 'statement', name: 'ENDIF', canonical: 'ENDIF' })
  assert.doesNotMatch(describeBuiltin(plain!), /规范名/)

  assert.equal(findBuiltin('NO_SUCH_BUILTIN_XYZ'), undefined)
  assert.equal(findBuiltin('   '), undefined)
})

test('fallback covers names the snapshot misses, while the snapshot keeps priority', () => {
  // ROUND 曾是快照未收的名字；2027-01-01 增量同步后经 MATH_EXTENSION 多签名表解析进入快照
  // （对应上游拼写 EXPOMENT 与正确拼写 EXPONENT 并存），兜底例子换用 EXPONENT / ADDSPCHARA。
  for (const name of ['EXPONENT', 'ADDSPCHARA']) {
    assert.equal(findReference(REFERENCE_ENTRIES, name), undefined, name)
    assert.ok(findBuiltin(name), name)
  }
  assert.ok(findReference(REFERENCE_ENTRIES, 'ABS'))
  assert.ok(findBuiltin('ABS'))
})

test('catalog mentions the builtin fallback counts', () => {
  const catalog = formatReferenceCatalog()
  assert.match(catalog, /内建函数 331 个/)
  assert.match(catalog, /语句名 315 个/)
  assert.ok(catalog.length < 6000, `${catalog.length} chars`)
})