/**
 * Corpus gate: the real project is the only input that can prove the structure
 * checker does not cry wolf.
 *
 * The checker used to count block words on physical lines, which flagged 256 of
 * 4,396 files (5.8%) on the reference corpus — every one of them legal code
 * (`{expr}` interpolation, `#PRINTL` picture art, `$LOOP` labels, `IF` inside
 * unquoted print text, `[SKIPSTART]` regions). After the logical-line rewrite
 * the same corpus yields **zero** block imbalance and **zero** `{}` problems.
 *
 * The gate is gated on `ERATW_GAMEDIR` (same variable emuera-lsp uses) and
 * samples evenly, like `tests/corpus.rs` there. Unset means **not run**, not
 * green: this repository never stores game text, so the corpus can only live on
 * the author's machine.
 *
 *   ERATW_GAMEDIR=/path/to/game npm test
 *
 * @module dsh-era-harness/test/corpus
 */

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { decodeErb } from '../src/domain/encoding.ts'
import { analyzeStructure } from '../src/domain/structure.ts'

/** How many files the gate looks at; 400 keeps a full run under a second. */
const SAMPLE_LIMIT = 400

/**
 * Ceiling for bracket imbalance in the sample.
 *
 * Indexed art tables (`AA:nn = <picture>`) put brackets in text position, and
 * without the CSV/ERD type tables an assignment to an indexed variable cannot
 * be told apart from one. Observed on the reference corpus: 9 of 4,396 files
 * (0.2%). Anything above 2% means the bracket rule regressed, not the corpus.
 */
const BRACKET_BAD_RATIO = 0.02

const GAME_ROOT = process.env.ERATW_GAMEDIR

/**
 * Collect `.erb` / `.erh` files under one directory.
 * @param dir - directory to walk.
 * @param out - accumulator.
 * @returns the same accumulator.
 */
async function walk(dir: string, out: string[]): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await walk(path, out)
    else if (/\.(erb|erh)$/i.test(entry.name)) out.push(path)
  }
  return out
}

/**
 * Evenly sample files so the run stays proportional to the limit.
 * @param files - full file list.
 * @param limit - maximum number of samples.
 * @returns the sampled subset.
 */
function sample(files: readonly string[], limit: number): string[] {
  const step = Math.max(1, Math.floor(files.length / limit))
  const picked: string[] = []
  for (let index = 0; index < files.length && picked.length < limit; index += step) {
    const file = files[index]
    if (file !== undefined) picked.push(file)
  }
  return picked
}

test('corpus has no block imbalance and no {} continuation errors', {
  skip: GAME_ROOT === undefined
    ? '跳过：未设置 ERATW_GAMEDIR（语料闸需要真实游戏根，本仓不存游戏文本）'
    : false,
}, async () => {
  const root = GAME_ROOT as string
  const erbRoot = join(root, 'ERB')
  let files: string[]
  try {
    files = await walk(erbRoot, [])
  } catch (error) {
    assert.fail(`ERB 目录不可读：${erbRoot}（${(error as Error).message}）`)
    return
  }
  assert.ok(files.length > 100, `语料文件数异常：${files.length}`)

  const picks = sample(files, SAMPLE_LIMIT)
  const blockBad: string[] = []
  const issueBad: string[] = []
  let bracketBad = 0

  for (const path of picks) {
    const { text } = decodeErb(await readFile(path))
    const report = analyzeStructure(text)
    if (Object.values(report.blocks).some(value => value !== 0)) blockBad.push(path)
    if (report.issues.length > 0) issueBad.push(`${path}: ${report.issues[0]?.kind ?? '?'}@L${report.issues[0]?.line ?? 0}`)
    if (Object.values(report.brackets).some(value => value !== 0)) bracketBad += 1
  }

  assert.deepEqual(
    blockBad.slice(0, 5),
    [],
    `块不平衡文件 ${blockBad.length}/${picks.length}（应为 0）：\n${blockBad.slice(0, 5).join('\n')}`,
  )
  assert.deepEqual(
    issueBad.slice(0, 5),
    [],
    `{} 续行块错误 ${issueBad.length}/${picks.length}（应为 0）：\n${issueBad.slice(0, 5).join('\n')}`,
  )
  assert.ok(
    bracketBad <= Math.ceil(picks.length * BRACKET_BAD_RATIO),
    `括号不平衡文件 ${bracketBad}/${picks.length}，超过 ${Math.round(BRACKET_BAD_RATIO * 100)}% 上限`,
  )
})
