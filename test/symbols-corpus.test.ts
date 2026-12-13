/**
 * Corpus gate: the symbol index must stay precise on the real project.
 *
 * Three numbers carry the whole claim, all measured on the reference corpus
 * (4,396 files, 172 MB, 120,032 functions):
 *
 * - **No duplicate non-event function.** Emuera keeps the first definition of a
 *   non-event function and warns; a second one is a real bug in the tree. The
 *   corpus has 7 duplicate names and **all** of them are `EVENT*`, which the
 *   engine allows to be defined many times.
 * - **Dead calls stay rare.** 15 unresolved names / 26 references out of
 *   158,963 static references (0.016%). A regression in name extraction — for
 *   example an ASCII-only identifier class — turns every Japanese function into
 *   "undefined" and blows this up by three orders of magnitude.
 * - **Formed calls are counted, not guessed.** `CALLFORM FOO{X}` cannot be
 *   resolved statically; it must be skipped rather than reported as dead.
 *
 * Gated on `ERATW_GAMEDIR`, like the structure gate. Unset means **not run**,
 * not green.
 *
 *   ERATW_GAMEDIR=/path/to/game npm test
 *
 * @module dsh-era-harness/test/symbols-corpus
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildSymbolIndex, clearSymbolCache, unresolvedReferences } from '../src/domain/symbols/index.ts'

/** Floor for the function count; a broken extractor lands far below this. */
const MIN_FUNCTIONS = 50000

/** Ceiling for dead statement references, as a share of all static references. */
const MAX_DEAD_RATIO = 0.005

const GAME_ROOT = process.env.ERATW_GAMEDIR

test('corpus index stays precise: no duplicate functions, few dead calls', {
  skip: GAME_ROOT === undefined
    ? '跳过：未设置 ERATW_GAMEDIR（语料闸需要真实游戏根，本仓不存游戏文本）'
    : false,
}, async () => {
  const root = GAME_ROOT as string
  clearSymbolCache()
  try {
    const index = await buildSymbolIndex(root)

    assert.ok(
      index.fileCount > 1000,
      `语料文件数异常：${index.fileCount}（ERB/ 是否存在于 ${root}？）`,
    )
    assert.ok(
      index.functions.size > MIN_FUNCTIONS,
      `函数定义只有 ${index.functions.size} 个，低于 ${MIN_FUNCTIONS}：名字抽取可能退化成 ASCII-only`,
    )

    const duplicates = [...index.functions.entries()]
      .filter(([, definitions]) => definitions.length > 1)
      .map(([key, definitions]) => ({ key, count: definitions.length }))
    const nonEvent = duplicates.filter(duplicate => !duplicate.key.startsWith('EVENT'))
    assert.deepEqual(
      nonEvent.slice(0, 5),
      [],
      `非事件函数重名 ${nonEvent.length} 个（引擎只保留先加载的那个）：`
      + nonEvent.slice(0, 5).map(item => `${item.key}×${item.count}`).join(', '),
    )

    let staticReferences = 0
    for (const list of index.functionRefs.values()) staticReferences += list.length
    for (const list of index.labelRefs.values()) staticReferences += list.length
    assert.ok(staticReferences > 100000, `静态引用只有 ${staticReferences} 个，抽取可能漏掉了 CALL 系语句`)

    const dead = unresolvedReferences(index, Number.MAX_SAFE_INTEGER)
    assert.ok(
      dead.length / staticReferences < MAX_DEAD_RATIO,
      `死引用 ${dead.length}/${staticReferences}，超过 ${MAX_DEAD_RATIO * 100}% 上限：`
      + dead.slice(0, 5).map(row => `${row.file}:${row.line} ${row.via} ${row.name}`).join(', '),
    )

    assert.ok(index.formedCalls > 0, '未识别到任何 CALLFORM 系语句：形成名分支可能失效')
    assert.ok(index.labels.size > 500, `标签作用域只有 ${index.labels.size} 个，$label 抽取可能失效`)
  } finally {
    clearSymbolCache()
  }
})
