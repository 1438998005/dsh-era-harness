/**
 * Engine-shaped logical lines for ERB sources.
 *
 * The structure check used to count block words on physical lines. That is not
 * how Emuera reads a file: it first folds `{}` continuation blocks, then runs a
 * stateful `[SKIPSTART]` / `[IF]` preprocessor, and only what survives reaches
 * the parser. A word inside a skipped region can never be a compile error, so
 * counting it produces warnings the engine would never agree with.
 *
 * This module reproduces that read step. Semantics follow Emuera's
 * `LogicalLineReader` / `ErbLoader` as documented (and ported to Rust) by
 * emuera-lsp's `crates/erbcc-lang/src/logical.rs` — MIT, see
 * `NOTICE-emuera-lsp.md`. Rules that matter here:
 *
 * - Line breaks: CR, LF and CRLF each end a line (same as `.NET ReadAllLines`).
 * - Leading blanks: space, tab and — by default — U+3000. `;!;` and `;^;` are
 *   **not** comments: scanning continues after them, so `;!;IF A` is a real
 *   `IF`. Any other `;` blanks the whole line.
 * - `{}` continuation: a line whose first non-blank char is `{` must contain
 *   nothing else; the block runs to a line that is exactly `}`, and the parts
 *   are joined with one space. Stray `}`, `{` with trailing text and a missing
 *   `}` are hard engine errors.
 * - `[SKIPSTART]..[SKIPEND]` is dead code by construction and is dropped.
 * - `[IF_DEBUG]` is always dead (`debugMode` is false in the engine).
 * - `[IF 宏]` / `[ELSEIF 宏]` / `[ELSE]` / `[ENDIF]`: see
 *   {@link LogicalScanOptions.macros} for why the default is "both branches
 *   live" rather than the engine's macro lookup.
 *
 * @module dsh-era-harness/domain/logical-lines
 */

/** What a logical line is, mirroring the engine's line classification. */
export type LogicalLineKind = 'code' | 'sharp' | 'function-label' | 'goto-label'

/** One logical line: the unit the engine's parser actually sees. */
export interface LogicalLine {
  /** 1-based line of the first physical line that contributed. */
  startLine: number
  /** 1-based line of the last physical line that contributed. */
  endLine: number
  /** Engine line class, decided by the first non-blank character. */
  kind: LogicalLineKind
  /** Line content with leading blanks/comments removed, blocks already folded. */
  content: string
}

/** A `{}` continuation block that the engine would reject. */
export type LogicalIssueKind =
  | 'stray-brace'
  | 'brace-with-text'
  | 'nested-brace'
  | 'unclosed-brace'
  | 'unclosed-preprocessor'

/** One structural error found while reading logical lines. */
export interface LogicalIssue {
  kind: LogicalIssueKind
  /** 1-based line the reader was on when the problem was detected. */
  line: number
  /** Message shaped for the edit tool's warning list. */
  message: string
}

/** Result of one read pass. */
export interface LogicalScan {
  lines: LogicalLine[]
  issues: LogicalIssue[]
}

/** Options for {@link scanLogicalLines}. */
export interface LogicalScanOptions {
  /**
   * Macro names known to be defined (`#DEFINE` from ERH files).
   *
   * Omitted means "we do not have a macro table". The engine would then treat
   * every `[IF 宏]` body as dead, but that is the wrong failure direction for a
   * warning-only tool: it would silently stop counting real code and miss a
   * genuine regression. So an omitted table keeps **both** branches live — legal
   * code balances inside each branch anyway, so the sum stays zero — while
   * `[SKIPSTART]` and `[IF_DEBUG]` (dead regardless of any macro) are still
   * dropped. Pass a table once ERH loading exists to get exact branch selection.
   */
  macros?: ReadonlySet<string>
  /**
   * Whether U+3000 counts as leading whitespace (Emuera's
   * `システムで全角スペースを半角として扱う`, default yes).
   *
   * The engine default is yes and the reference corpus does not override it, so
   * this defaults to true. A project that turns it off would make a full-width
   * indent part of the statement, which no block keyword can start with.
   */
  allowFullWidthSpace?: boolean
}

/**
 * Split text into physical lines the way `.NET ReadAllLines` does.
 *
 * A trailing newline does not yield a final empty line, which is what the
 * engine assumes when it numbers lines for diagnostics.
 *
 * @param text - decoded source text.
 * @returns one entry per physical line.
 */
export function splitPhysicalLines(text: string): string[] {
  const lines: string[] = []
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x0a) {
      lines.push(text.slice(start, index))
      start = index + 1
    } else if (code === 0x0d) {
      lines.push(text.slice(start, index))
      if (text.charCodeAt(index + 1) === 0x0a) index += 1
      start = index + 1
    }
  }
  if (start < text.length) lines.push(text.slice(start))
  return lines
}

/**
 * Index of the first character the engine would treat as the statement start.
 *
 * Space, tab and (when enabled) U+3000 are skipped. `;!;` and `;^;` are skipped
 * *and scanning continues* — they exist so a line can look like a comment to
 * other tools while remaining code. Any other `;` returns the line length
 * (whole line is a comment).
 *
 * @param line - one physical line.
 * @param allowFullWidthSpace - whether U+3000 counts as whitespace.
 * @returns index into `line`; equals `line.length` when the line is blank.
 */
function skipLeadingBlanks(line: string, allowFullWidthSpace: boolean): number {
  let index = 0
  while (index < line.length) {
    const char = line[index]
    if (char === ' ' || char === '\t' || (allowFullWidthSpace && char === '\u3000')) {
      index += 1
      continue
    }
    if (char === ';') {
      const marker = line.slice(index, index + 3)
      if (marker === ';!;' || marker === ';^;') {
        index += 3
        continue
      }
      return line.length
    }
    return index
  }
  return index
}

/** Preprocessor bookkeeping, one instance per file. */
interface Preprocessor {
  /** `undefined` means "no macro table", see {@link LogicalScanOptions.macros}. */
  macros: ReadonlySet<string> | undefined
  skip: boolean
  /** 1-based line of the `[SKIPSTART]` that opened the current skip region. */
  skipLine: number | undefined
  done: boolean
  disabled: boolean
  disabledStack: boolean[]
  doneStack: boolean[]
  match: string[]
}

function isMacroDefined(preprocessor: Preprocessor, token: string): boolean {
  return preprocessor.macros?.has(token.toUpperCase()) ?? false
}

/**
 * Apply one `[KEYWORD 宏]` line to the preprocessor state.
 *
 * Mirrors `ErbLoader.AddKeyWord`: keywords that take no operand ignore the line
 * when an operand is present, and closing keywords only act when the match stack
 * agrees with them (a stray `[ENDIF]` is a warning upstream, not a state change).
 *
 * @param preprocessor - mutable state.
 * @param keyword - uppercased keyword, possibly empty.
 * @param operand - second identifier on the line, possibly empty.
 * @param lineNo - 1-based line, kept for the unclosed-`[SKIPSTART]` report.
 */
function applyPreprocessor(preprocessor: Preprocessor, keyword: string, operand: string, lineNo: number): void {
  const pushFrame = (): void => {
    preprocessor.match.push('ELSEIF')
    preprocessor.disabledStack.push(preprocessor.disabled)
    preprocessor.doneStack.push(preprocessor.done)
  }
  const popFrame = (): void => {
    preprocessor.disabled = preprocessor.disabledStack.pop() ?? false
    preprocessor.done = preprocessor.doneStack.pop() ?? false
  }

  switch (keyword) {
    case 'SKIPSTART':
      if (operand !== '' || preprocessor.skip) return
      preprocessor.match.push('SKIPEND')
      preprocessor.disabledStack.push(preprocessor.disabled)
      preprocessor.doneStack.push(preprocessor.done)
      preprocessor.skip = true
      preprocessor.skipLine = lineNo
      preprocessor.disabled = true
      preprocessor.done = false
      return
    case 'IF_DEBUG':
      if (operand !== '') return
      pushFrame()
      // The engine hard-codes debugMode = false, so this branch is always dead.
      preprocessor.disabled = true
      preprocessor.done = false
      return
    case 'IF_NDEBUG':
      if (operand !== '') return
      pushFrame()
      preprocessor.disabled = false
      preprocessor.done = true
      return
    case 'IF':
      if (operand === '') return
      pushFrame()
      if (preprocessor.macros === undefined) {
        preprocessor.disabled = false
        preprocessor.done = false
      } else {
        preprocessor.disabled = !isMacroDefined(preprocessor, operand)
        preprocessor.done = !preprocessor.disabled
      }
      return
    case 'ELSEIF':
      if (operand === '') return
      if (preprocessor.match.pop() !== 'ELSEIF') return
      preprocessor.match.push('ELSEIF')
      if (preprocessor.macros === undefined) {
        preprocessor.disabled = false
        preprocessor.done = false
      } else {
        preprocessor.disabled = preprocessor.done || !isMacroDefined(preprocessor, operand)
        preprocessor.done = preprocessor.done || !preprocessor.disabled
      }
      return
    case 'ELSE':
      if (operand !== '') return
      if (preprocessor.match.pop() !== 'ELSEIF') return
      preprocessor.match.push('ENDIF')
      preprocessor.disabled = preprocessor.macros === undefined ? false : preprocessor.done
      preprocessor.done = true
      return
    case 'SKIPEND':
      if (operand !== '') return
      if (preprocessor.match.pop() !== 'SKIPEND') return
      preprocessor.skip = false
      preprocessor.skipLine = undefined
      popFrame()
      return
    case 'ENDIF':
      if (operand !== '') return
      {
        const last = preprocessor.match.pop()
        if (last !== 'ENDIF' && last !== 'ELSEIF') return
      }
      popFrame()
      return
    default:
      return
  }
}

/**
 * Read one ERB text into the logical lines the engine's parser would see.
 *
 * @param text - decoded source text (BOM already stripped).
 * @param options - macro table, see {@link LogicalScanOptions}.
 * @returns surviving logical lines plus `{}` block errors.
 */
export function scanLogicalLines(text: string, options: LogicalScanOptions = {}): LogicalScan {
  const physical = splitPhysicalLines(text)
  const lines: LogicalLine[] = []
  const issues: LogicalIssue[] = []
  const allowFullWidthSpace = options.allowFullWidthSpace ?? true
  const preprocessor: Preprocessor = {
    macros: options.macros,
    skip: false,
    skipLine: undefined,
    done: false,
    disabled: false,
    disabledStack: [],
    doneStack: [],
    match: [],
  }

  let index = 0
  while (index < physical.length) {
    const startLine = index + 1
    let content = physical[index] ?? ''
    index += 1
    let start = skipLeadingBlanks(content, allowFullWidthSpace)
    if (start >= content.length) continue
    let first = content[start]

    if (!preprocessor.disabled) {
      if (first === '}') {
        issues.push({
          kind: 'stray-brace',
          line: startLine,
          message: `第 ${startLine} 行以 } 开头，但没有对应的 { 续行块：Emuera 会直接报错。`,
        })
        continue
      }
      if (first === '{') {
        if (content.trim() !== '{') {
          issues.push({
            kind: 'brace-with-text',
            line: startLine,
            message: `第 ${startLine} 行以 { 开头但后面还有别的字符：{ 必须独占一行，Emuera 会直接报错。`,
          })
          continue
        }
        const parts: string[] = []
        let closed = false
        let lastLine = startLine
        while (index < physical.length) {
          const next = physical[index] ?? ''
          lastLine = index + 1
          index += 1
          const span = next.trimStart()
          if (span !== '' && span.startsWith('}')) {
            if (span.trim() === '}') {
              closed = true
              break
            }
            issues.push({
              kind: 'brace-with-text',
              line: lastLine,
              message: `第 ${lastLine} 行以 } 开头但后面还有别的字符：} 必须独占一行，Emuera 会直接报错。`,
            })
            // The block did end, badly; reporting it as unclosed too would double-count one mistake.
            closed = true
            break
          }
          if (span.trim() === '{') {
            issues.push({
              kind: 'nested-brace',
              line: lastLine,
              message: `第 ${lastLine} 行在续行块内又起了 {：块不能嵌套，Emuera 会直接报错。`,
            })
            continue
          }
          if (span !== '') parts.push(next)
        }
        if (!closed) {
          issues.push({
            kind: 'unclosed-brace',
            line: startLine,
            message: `第 ${startLine} 行起了 { 续行块，但到文件结束都没有闭合的 }：Emuera 会直接报错。`,
          })
        }
        content = parts.join(' ')
        start = skipLeadingBlanks(content, allowFullWidthSpace)
        if (start >= content.length) continue
        first = content[start]
      }
    }

    if (first === '[' && content[start + 1] !== '[') {
      const match = /^\[\s*([^\s\]]*)\s*([^\s\]]*)/.exec(content.slice(start))
      applyPreprocessor(preprocessor, (match?.[1] ?? '').toUpperCase(), match?.[2] ?? '', startLine)
      continue
    }

    if (preprocessor.disabled) continue

    const kind: LogicalLineKind = first === '#'
      ? 'sharp'
      : first === '@'
        ? 'function-label'
        : first === '$'
          ? 'goto-label'
          : 'code'
    lines.push({ startLine, endLine: index, kind, content: content.slice(start) })
  }

  // A `[SKIPSTART]` still open at EOF drops everything after it. The engine only
  // warns at file end, but for a warning tool the silence is worse than the
  // warning: the file would look perfectly balanced because nothing was counted.
  if (preprocessor.skip && preprocessor.skipLine !== undefined) {
    issues.push({
      kind: 'unclosed-preprocessor',
      line: preprocessor.skipLine,
      message: `第 ${preprocessor.skipLine} 行的 [SKIPSTART] 到文件结束都没有 [SKIPEND]：其后的内容不会被读到，Emuera 会在文件末尾告警。`,
    })
  }

  return { lines, issues }
}
