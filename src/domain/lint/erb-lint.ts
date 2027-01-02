/**
 * Content-level lint for one ERB file: semantic traps the symbol index cannot
 * see because they live inside a single line.
 *
 * Two checks, both ported from emuera-tty's loadcheck/lint analysis
 * (知识库/22 §22.3 A1/A6):
 *
 * 1. **String comparison operators.** Vanilla Emuera (through EEv) evaluates
 *    string `>=` and `<=` as strict `<` — the bug is fixed only in
 *    EEv56-anontw / EEv57. `IF RESULTS >= "abc"` therefore means
 *    `RESULTS < "abc"`, which is almost never what the author meant. The check
 *    flags comparisons where at least one operand looks like a string: a
 *    literal, a `STR:`-family variable, `RESULTS`, or a call to a built-in
 *    that returns STR (from the emuera-lsp builtin table).
 * 2. **`#` meta-line position.** The engine accepts `#DIM` / `#LOCALSIZE` /
 *    `#FUNCTION` … only immediately after the `@function` declaration (its own
 *    message: `#行只能在函数声明后立刻使用`). A meta line that follows a
 *    statement or a `$label` inside the function body is rejected at load.
 *
 * Both checks are *advisory* warnings, not write blockers; the edit tool
 * reports them through the same `warnings` channel as the structure checker,
 * using the same relative-worsening rule: an edit is only warned about when it
 * adds occurrences, never for a problem the file already had.
 *
 * Known blind spots (documented in 知识库/22 §22.8): lines that begin with a
 * `PRINT`-family statement carry raw text where `A >= B` is not an expression,
 * so they are skipped; the check would otherwise flood on banner art. Lines
 * inside `PRINTDATA`/`STRDATA`/`DATALIST` raw blocks are skipped for the same
 * reason.
 *
 * @module dsh-era-harness/domain/lint
 */

import { BUILTIN_FUNCTIONS } from '../reference/builtins.ts'

/** Hard cap on reported rows per check, so a pathological file stays bounded. */
const MAX_ROWS_PER_CHECK = 50

/** One string-comparison suspect. */
export interface StringCompareSuspect {
  /** 1-based line number in the scanned text. */
  line: number
  /** The operator as written. */
  operator: '>=' | '<='
  /** Trimmed statement text, for display. */
  snippet: string
}

/** One misplaced `#` meta line. */
export interface MetaLineIssue {
  /** 1-based line number in the scanned text. */
  line: number
}

/** Result of one content check: bounded rows plus the true total. */
export interface LintScan<T> {
  /** Rows kept for display (at most {@link MAX_ROWS_PER_CHECK}). */
  rows: T[]
  /** Total occurrences found, even beyond the kept rows. */
  total: number
}

/** Raw-block openers: everything below until the matching END line is data. */
const RAW_BLOCK_OPEN_RE = /^\s*(PRINTDATA\w*|STRDATA\w*|DATALIST)\b/i
/** Raw-block closers. */
const RAW_BLOCK_CLOSE_RE = /^\s*END(DATALIST|DATA)\b/i
/** `PRINT`-family statements print raw text; `A >= B` there is not an expression. */
const RAW_PRINT_RE = /^PRINT/i
/** A `#` meta line in statement position. */
const META_LINE_RE = /^#/

/**
 * Split one source line into its statement text (comments removed, strings
 * kept as literals) plus the string-literal spans inside it.
 *
 * A `;` (half or full width) outside a string starts a comment. String
 * literals are `"…"` toggles; a doubled `""` inside a string toggles twice and
 * therefore keeps the in-string state, which is the behaviour the engine's
 * expression parser needs here.
 *
 * @param line - one raw source line.
 * @returns the comment-stripped, trimmed statement and literal spans relative to it.
 */
function splitStatement(line: string): { statement: string; literals: Array<[number, number]> } {
  let statement = ''
  const literals: Array<[number, number]> = []
  let inString = false
  let start = -1
  for (let index = 0; index < line.length; index += 1) {
    const code = line.charCodeAt(index)
    const isQuote = code === 0x22
    if (inString) {
      if (isQuote) {
        literals.push([start, statement.length])
        inString = false
        start = -1
        statement += '"'
        continue
      }
      statement += line[index]
      continue
    }
    if (isQuote) {
      inString = true
      start = statement.length
      statement += '"'
      continue
    }
    if (code === 0x3b || code === 0xff1b) break
    statement += line[index]
  }
  if (inString) {
    // Unterminated literal: keep what we have so the operand scan still works.
    literals.push([start, statement.length])
  }
  return { statement: statement.replace(/^[\s\u3000]+|[\s\u3000]+$/g, ''), literals }
}

/** Whether `index` sits inside any recorded literal span. */
function inLiteral(literals: ReadonlyArray<readonly [number, number]>, index: number): boolean {
  return literals.some(([start, end]) => index >= start && index < end)
}

/**
 * Trim the operand on the left of an operator at `opIndex`.
 * @param statement - comment-stripped statement text.
 * @param opIndex - index of the first operator character.
 * @returns the operand text.
 */
function leftOperand(statement: string, opIndex: number): string {
  let depth = 0
  let start = 0
  for (let index = opIndex - 1; index >= 0; index -= 1) {
    const code = statement.charCodeAt(index)
    if (code === 0x29) depth += 1
    else if (code === 0x28) {
      if (depth === 0) {
        start = index + 1
        break
      }
      depth -= 1
    } else if (depth === 0 && (code === 0x2c || code === 0x3c || code === 0x3e || code === 0x3d || code === 0x21)) {
      start = index + 1
      break
    }
  }
  return statement.slice(start, opIndex)
}

/**
 * Trim the operand on the right of an operator ending at `opEnd`.
 * @param statement - comment-stripped statement text.
 * @param opEnd - index just past the operator.
 * @returns the operand text.
 */
function rightOperand(statement: string, opEnd: number): string {
  let depth = 0
  for (let index = opEnd; index < statement.length; index += 1) {
    const code = statement.charCodeAt(index)
    if (code === 0x28) depth += 1
    else if (code === 0x29) {
      if (depth === 0) return statement.slice(opEnd, index)
      depth -= 1
    } else if (depth === 0 && (code === 0x2c || code === 0x3c || code === 0x3e || code === 0x3d || code === 0x21)) {
      return statement.slice(opEnd, index)
    }
  }
  return statement.slice(opEnd)
}

/**
 * Whether one operand text looks like a string-typed expression.
 * @param operand - trimmed operand text.
 * @returns true when it is a literal, a `STR:`-family variable, `RESULTS`, or
 *   a call to a builtin that returns STR.
 */
function isStringishOperand(operand: string): boolean {
  const text = operand.trim()
  if (text === '') return false
  if (text.includes('"')) return true
  if (/^(STR|STRNAME|SAVEDATA_TEXT)\s*:/i.test(text)) return true
  if (/^RESULTS$/i.test(text)) return true
  const call = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(text)
  if (call !== null) {
    const row = BUILTIN_FUNCTIONS[call[1]!.toUpperCase()]
    if (row !== undefined && row[0] === 'STR') return true
  }
  return false
}

/**
 * Scan one text for string comparisons using `>=` / `<=`.
 *
 * @param text - decoded ERB text.
 * @returns bounded rows plus the total count.
 */
export function stringCompareSuspects(text: string): LintScan<StringCompareSuspect> {
  const rows: StringCompareSuspect[] = []
  let total = 0
  let inRawBlock = false
  const lines = text.split(/\r\n|\n|\r/)

  for (let index = 0; index < lines.length; index += 1) {
    const { statement, literals } = splitStatement(lines[index] ?? '')
    if (statement === '') continue
    if (inRawBlock) {
      if (RAW_BLOCK_CLOSE_RE.test(statement)) inRawBlock = false
      continue
    }
    if (RAW_BLOCK_OPEN_RE.test(statement)) {
      inRawBlock = true
      continue
    }
    if (RAW_PRINT_RE.test(statement)) continue

    for (let cursor = 0; cursor < statement.length - 1; cursor += 1) {
      if (inLiteral(literals, cursor)) continue
      const two = statement.slice(cursor, cursor + 2)
      if (two !== '>=' && two !== '<=') continue
      if (inLiteral(literals, cursor + 1)) continue
      const right = rightOperand(statement, cursor + 2)
      const left = leftOperand(statement, cursor)
      if (!isStringishOperand(left) && !isStringishOperand(right)) {
        // Integer comparison: not a suspect, keep scanning.
        continue
      }
      total += 1
      if (rows.length < MAX_ROWS_PER_CHECK) {
        rows.push({
          line: index + 1,
          operator: two,
          snippet: statement.length > 160 ? `${statement.slice(0, 160)}…` : statement,
        })
      }
    }
  }
  return { rows, total }
}

/**
 * Scan one text for `#` meta lines placed after the function body began.
 *
 * Legal positions: at file scope before the first `@function` (global
 * variables), and any number of consecutive meta lines immediately after a
 * function declaration. A meta line after any other content line (statement,
 * `$label`) inside a function is rejected by the engine at load.
 *
 * @param text - decoded ERB text.
 * @returns bounded rows plus the total count.
 */
export function metaLineIssues(text: string): LintScan<MetaLineIssue> {
  const rows: MetaLineIssue[] = []
  let total = 0
  let inRawBlock = false
  let inFunction = false
  let headerOpen = false
  const lines = text.split(/\r\n|\n|\r/)

  for (let index = 0; index < lines.length; index += 1) {
    const { statement } = splitStatement(lines[index] ?? '')
    if (statement === '') continue
    if (inRawBlock) {
      if (RAW_BLOCK_CLOSE_RE.test(statement)) inRawBlock = false
      continue
    }
    if (RAW_BLOCK_OPEN_RE.test(statement)) {
      inRawBlock = true
      // A raw block is function-body content: the header zone is over.
      headerOpen = false
      continue
    }
    if (statement.charCodeAt(0) === 0x40) {
      // `@function` declaration: the header zone opens again.
      inFunction = true
      headerOpen = true
      continue
    }
    if (META_LINE_RE.test(statement)) {
      if (inFunction && !headerOpen) {
        total += 1
        if (rows.length < MAX_ROWS_PER_CHECK) rows.push({ line: index + 1 })
      }
      // Consecutive meta lines stay legal while the header zone is open.
      continue
    }
    headerOpen = false
  }
  return { rows, total }
}

/** Maximum warnings one edit may add. */
export const MAX_LINT_WARNINGS = 5

/** One finding rendered for the edit tool's warnings array. */
export interface LintFinding {
  kind: 'string-compare' | 'meta-line'
  line: number
  message: string
}

/**
 * Compare the two scans and keep only rows the edit actually added, keyed on
 * content (not line numbers, which shift with insertions).
 * @param before - rows from the pre-edit text.
 * @param after - rows from the post-edit text.
 * @returns rows in `after` that have no content match in `before`.
 */
function addedRows<T>(
  before: LintScan<T>,
  after: LintScan<T>,
  keyOf: (row: T) => string,
): T[] {
  if (after.total <= before.total) return []
  const keys = new Set(before.rows.map(keyOf))
  return after.rows.filter(row => !keys.has(keyOf(row)))
}

/**
 * Lint one edit's outcome: warn only when the edit adds occurrences of either
 * semantic trap, mirroring the structure checker's relative-worsening rule.
 *
 * @param before - decoded text before the edit.
 * @param after - decoded text after the edit.
 * @param limit - maximum warnings to return (default {@link MAX_LINT_WARNINGS}).
 * @returns findings with ready-to-render messages.
 */
export function lintWarnings(before: string, after: string, limit = MAX_LINT_WARNINGS): LintFinding[] {
  const findings: LintFinding[] = []
  const beforeSuspects = stringCompareSuspects(before)
  const afterSuspects = stringCompareSuspects(after)
  const newSuspects = addedRows(beforeSuspects, afterSuspects, r => `${r.operator}\u0000${r.snippet}`)
  for (const suspect of newSuspects.slice(0, limit - findings.length)) {
    findings.push({
      kind: 'string-compare',
      line: suspect.line,
      message:
        `[lint] line ${suspect.line}: string comparison with ${suspect.operator} — vanilla Emuera evaluates `
        + `string >=/<= as strict '<' (fixed only in EEv56-anontw/EEv57), so '${suspect.snippet}' does not mean `
        + 'greater-or-equal; rewrite with <, >, == or != to be explicit',
    })
  }
  if (findings.length < limit && afterSuspects.total > beforeSuspects.total && newSuspects.length === 0) {
    findings.push({
      kind: 'string-compare',
      line: 0,
      message: `[lint] ${afterSuspects.total - beforeSuspects.total} more string >=/<= comparison(s) added (identical to existing ones; line-level detail suppressed)`,
    })
  }

  const beforeMeta = metaLineIssues(before)
  const afterMeta = metaLineIssues(after)
  const newMeta = addedRows(beforeMeta, afterMeta, r => String(r.line))
  for (const issue of newMeta.slice(0, limit - findings.length)) {
    findings.push({
      kind: 'meta-line',
      line: issue.line,
      message:
        `[lint] line ${issue.line}: '#…' meta line after the function body started — the engine only accepts # lines `
        + 'immediately after the @function declaration (#行只能在函数声明后立刻使用); move it into the function header',
    })
  }
  if (findings.length < limit && afterMeta.total > beforeMeta.total && newMeta.length === 0) {
    findings.push({
      kind: 'meta-line',
      line: 0,
      message: `[lint] ${afterMeta.total - beforeMeta.total} more misplaced # meta line(s) added (identical positions already present; detail suppressed)`,
    })
  }
  return findings
}
