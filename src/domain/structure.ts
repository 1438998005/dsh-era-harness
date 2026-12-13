/**
 * Relative ERB block-structure check.
 *
 * Upstream eraTW trees contain files that are already unbalanced in isolation
 * (includes, preprocessor branches, generated fragments). A validator that
 * demands perfect balance would warn on every edit. This module only reports a
 * block or bracket whose absolute imbalance got **worse** because of the edit.
 * A sign flip of equal magnitude (−1 → +1) is deliberately not reported: both
 * states are already broken, and the engine compile is the authority there.
 *
 * The read step is not lexical guesswork: {@link scanLogicalLines} folds `{}`
 * continuation blocks and drops `[SKIPSTART]` regions the way the engine does,
 * and a block word only counts when it sits in **statement position** — the
 * first token of a logical line. That is what the engine dispatches on, which
 * is why `$LOOP` (a label) or `PRINTL IF you go` (raw text) no longer move the
 * counters. Brackets are skipped inside raw print text for the same reason:
 * `#PRINTL` picture characters are not syntax.
 *
 * @module dsh-era-harness/domain/structure
 */

import { scanLogicalLines } from './logical-lines.ts'
import type { LogicalIssue, LogicalIssueKind, LogicalScanOptions } from './logical-lines.ts'

/** Block pairs counted by the checker. */
const BLOCK_PAIRS: readonly { open: string; close: string; label: string }[] = [
  { open: 'IF', close: 'ENDIF', label: 'IF/ENDIF' },
  { open: 'FOR', close: 'NEXT', label: 'FOR/NEXT' },
  { open: 'WHILE', close: 'WEND', label: 'WHILE/WEND' },
  { open: 'SELECTCASE', close: 'ENDSELECT', label: 'SELECTCASE/ENDSELECT' },
  { open: 'DO', close: 'LOOP', label: 'DO/LOOP' },
  { open: 'REPEAT', close: 'REND', label: 'REPEAT/REND' },
  { open: 'TRYCATCH', close: 'ENDTRYCATCH', label: 'TRYCATCH/ENDTRYCATCH' },
]

/**
 * Bracket pairs counted outside strings and comments.
 *
 * `{}` is deliberately absent: in ERB it is either a continuation marker (eaten
 * by the logical-line reader) or a literal character inside print text, never a
 * bracket that must balance.
 */
const BRACKET_PAIRS = [
  { open: '(', close: ')', label: '()' },
  { open: '[', close: ']', label: '[]' },
] as const

/** `{` continuation and preprocessor problems, in the order they are reported. */
const ISSUE_KINDS: readonly LogicalIssueKind[] = [
  'unclosed-brace',
  'stray-brace',
  'brace-with-text',
  'nested-brace',
  'unclosed-preprocessor',
]

/** Human labels for the continuation-block problems. */
const ISSUE_LABELS: Record<LogicalIssueKind, string> = {
  'unclosed-brace': '{} 续行块未闭合',
  'stray-brace': '{} 续行块多余闭合',
  'brace-with-text': '{} 续行块标记行有多余字符',
  'nested-brace': '{} 续行块嵌套',
  'unclosed-preprocessor': '[SKIPSTART] 未闭合',
}

/** First token of a statement, which is what the engine dispatches on. */
const STATEMENT_TOKEN = /^[A-Za-z_][A-Za-z0-9_]*/

/**
 * Print-family statements that take **raw text**, not an expression.
 *
 * `PRINTV` / `PRINTVL` / `PRINTS` / `PRINTSL` are excluded: those take an
 * expression, so brackets there are real syntax.
 */
const PRINT_EXPRESSION_STATEMENT = /^(?:DEBUG)?PRINT(?:V|VL|S|SL)$/

/**
 * Upper bound for the write-time hint.
 *
 * The scan allocates one string per logical line. Real ERB files are far below
 * this (the largest in the reference corpus is ~2.3 MB); past the limit the
 * engine compile is the better check, so the hint returns nothing rather than
 * spending hundreds of milliseconds on a write.
 */
const STRUCTURE_SCAN_LIMIT = 8 * 1024 * 1024

/** Balance of one text: opens minus closes. */
export interface StructureReport {
  /** Per block label, opens minus closes. */
  blocks: Record<string, number>
  /** Per bracket label, opens minus closes. */
  brackets: Record<string, number>
  /** `{}` continuation problems found while reading logical lines. */
  issues: LogicalIssue[]
}

/** A warning about an edit that made structure worse. */
export interface StructureWarning {
  /** Stable kind, useful for tests and future rendering. */
  kind: 'block' | 'bracket' | 'logical'
  /** Human label such as `IF/ENDIF`. */
  label: string
  /** Imbalance (or problem count) before the edit. */
  before: number
  /** Imbalance (or problem count) after the edit. */
  after: number
  /** Chinese sentence shown after the diff. */
  message: string
}

/** Options forwarded to the logical-line reader. */
export type StructureOptions = LogicalScanOptions

/**
 * Remove strings and `;` comments from one logical line.
 *
 * `;!;` and `;^;` are not comment starts (the engine keeps scanning past them),
 * so they are left in place and their payload still counts.
 *
 * @param line - one logical line.
 * @returns code-only text of the same length.
 */
function stripStringsAndComments(line: string): string {
  let out = ''
  let inString = false
  let inComment = false
  let escaped = false
  for (const char of line) {
    if (inComment) {
      out += ' '
      continue
    }
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (char === '\\') {
        escaped = true
      } else if (char === '"') {
        inString = false
      }
      out += ' '
      continue
    }
    if (char === '"') {
      inString = true
      out += ' '
      continue
    }
    if (char === ';') {
      inComment = true
      out += ' '
      continue
    }
    out += char
  }
  return out
}

/**
 * First statement token of a code line, uppercased.
 *
 * Exported because the symbol index dispatches on the same token: what counts
 * as a `CALL` for the structure check must be the same `CALL` the index follows.
 *
 * @param content - logical line content (no leading blanks).
 * @returns the token, or `undefined` when the line does not start with one.
 */
export function statementToken(content: string): string | undefined {
  return STATEMENT_TOKEN.exec(content)?.[0].toUpperCase()
}

/**
 * True for print statements whose argument is raw text.
 * @param token - uppercased statement token.
 * @returns whether brackets on this line are literal characters.
 */
export function isRawTextStatement(token: string): boolean {
  if (!token.startsWith('PRINT') && !token.startsWith('DEBUGPRINT')) return false
  return !PRINT_EXPRESSION_STATEMENT.test(token)
}

/**
 * Count block words and brackets in one text.
 * @param text - full ERB text.
 * @param options - macro table for `[IF]`, see {@link StructureOptions}.
 * @returns balances; positive means more opens than closes.
 */
export function analyzeStructure(text: string, options: StructureOptions = {}): StructureReport {
  const scan = scanLogicalLines(text, options)
  const blocks: Record<string, number> = {}
  for (const pair of BLOCK_PAIRS) blocks[pair.label] = 0
  const brackets: Record<string, number> = {}
  for (const pair of BRACKET_PAIRS) brackets[pair.label] = 0

  for (const line of scan.lines) {
    const token = line.kind === 'code' ? statementToken(line.content) : undefined
    if (token !== undefined) {
      for (const pair of BLOCK_PAIRS) {
        if (token === pair.open) blocks[pair.label] = (blocks[pair.label] ?? 0) + 1
        else if (token === pair.close) blocks[pair.label] = (blocks[pair.label] ?? 0) - 1
      }
      // Raw print text carries picture characters, not syntax.
      if (isRawTextStatement(token)) continue
    }
    // Cheap gate: most lines carry no bracket at all.
    if (!/[()[\]]/.test(line.content)) continue
    const code = stripStringsAndComments(line.content)
    for (const char of code) {
      for (const pair of BRACKET_PAIRS) {
        if (char === pair.open) brackets[pair.label] = (brackets[pair.label] ?? 0) + 1
        else if (char === pair.close) brackets[pair.label] = (brackets[pair.label] ?? 0) - 1
      }
    }
  }
  return { blocks, brackets, issues: scan.issues }
}

/**
 * Count issues per kind.
 * @param issues - issues from one scan.
 * @returns counts keyed by issue kind.
 */
function countIssues(issues: readonly LogicalIssue[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const issue of issues) counts[issue.kind] = (counts[issue.kind] ?? 0) + 1
  return counts
}

/**
 * Compare two texts and report only the parts whose absolute imbalance grew.
 * @param before - text before the edit.
 * @param after - text after the edit.
 * @param options - macro table for `[IF]`, see {@link StructureOptions}.
 * @returns warnings; an empty list means "not worse".
 */
export function structureWarnings(before: string, after: string, options: StructureOptions = {}): StructureWarning[] {
  if (before.length > STRUCTURE_SCAN_LIMIT || after.length > STRUCTURE_SCAN_LIMIT) return []

  const oldReport = analyzeStructure(before, options)
  const newReport = analyzeStructure(after, options)
  const warnings: StructureWarning[] = []

  for (const pair of BLOCK_PAIRS) {
    const oldValue = oldReport.blocks[pair.label] ?? 0
    const newValue = newReport.blocks[pair.label] ?? 0
    if (Math.abs(newValue) > Math.abs(oldValue)) {
      warnings.push({
        kind: 'block',
        label: pair.label,
        before: oldValue,
        after: newValue,
        message: `${pair.label} 的不平衡变大了：编辑前 ${oldValue}，编辑后 ${newValue}；请检查是否少写或多写了配对行。`,
      })
    }
  }

  for (const pair of BRACKET_PAIRS) {
    const oldValue = oldReport.brackets[pair.label] ?? 0
    const newValue = newReport.brackets[pair.label] ?? 0
    if (Math.abs(newValue) > Math.abs(oldValue)) {
      warnings.push({
        kind: 'bracket',
        label: pair.label,
        before: oldValue,
        after: newValue,
        message: `${pair.label} 括号的不平衡变大了：编辑前 ${oldValue}，编辑后 ${newValue}；请检查括号配对。`,
      })
    }
  }

  const oldIssues = countIssues(oldReport.issues)
  const newIssues = countIssues(newReport.issues)
  for (const issueKind of ISSUE_KINDS) {
    const oldValue = oldIssues[issueKind] ?? 0
    const newValue = newIssues[issueKind] ?? 0
    if (newValue <= oldValue) continue
    // Report the first problem that is *new*, not the first of its kind: a file
    // that already had one unclosed block and gained another must point at the
    // one this edit introduced.
    const sameKind = newReport.issues.filter(issue => issue.kind === issueKind)
    const reported = sameKind[Math.min(oldValue, sameKind.length - 1)] ?? sameKind[0]
    warnings.push({
      kind: 'logical',
      label: ISSUE_LABELS[issueKind],
      before: oldValue,
      after: newValue,
      message: `${reported?.message ?? ISSUE_LABELS[issueKind]}（编辑前 ${oldValue} 处，编辑后 ${newValue} 处）`,
    })
  }

  return warnings
}

/**
 * Render warnings for the edit tool's output.
 * @param warnings - result of {@link structureWarnings}.
 * @returns text lines, or an empty string.
 */
export function formatStructureWarnings(warnings: readonly StructureWarning[]): string {
  if (warnings.length === 0) return ''
  return warnings.map(warning => `[structure] ${warning.message}`).join('\n')
}
