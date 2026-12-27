/**
 * Extract the symbols one ERB/ERH file declares and the references it makes.
 *
 * The extraction runs on {@link scanLogicalLines}, so a definition inside a
 * `[SKIPSTART]` region or a `{}` continuation block is seen exactly as the
 * engine sees it. Two engine facts drive the rest:
 *
 * - **Function names are not ASCII.** 29,669 of the 120,032 functions in the
 *   reference corpus carry Japanese characters (`@SET_MOB_COMBINATION_鴉天狗`).
 *   An `[A-Za-z_]` identifier class silently collapses them into one bogus
 *   symbol, so names are read as "everything up to `(`, `,` or whitespace".
 * - **`#FUNCTION` / `#FUNCTIONS` are attributes, not declarations.** They sit
 *   *after* the `@label` they describe, and only until the first real statement
 *   of the body. The label owns the name.
 *
 * Raw-text regions are excluded from reference scanning: a `PRINTL` argument and
 * the body of a `PRINTDATA`/`STRDATA` block are text, so `foo(` inside them is
 * a character sequence, not a call.
 *
 * `[[name]]` is blanked before scanning. It is an EraMakerEx text macro
 * resolved to a numeric literal at load time (`CSV/_Rename.csv`, left column =
 * replacement, right column = the spelling used in ERB), so it never names a
 * symbol.
 *
 * @module dsh-era-harness/domain/symbols/extract
 */

import { isRawTextStatement, statementToken } from '../structure.ts'
import { scanLogicalLines } from '../logical-lines.ts'
import type { LogicalScanOptions } from '../logical-lines.ts'
import type { FileSymbols, ReferenceKind, SymbolDefinition, SymbolReference } from './types.ts'

/** Statements whose operand is a function name, and how they reach it. */
const FUNCTION_STATEMENTS: ReadonlyMap<string, ReferenceKind> = new Map<string, ReferenceKind>([
  ['CALL', 'call'],
  ['TRYCALL', 'call'],
  ['TRYCCALL', 'call'],
  ['CALLF', 'call'],
  ['TRYCALLF', 'call'],
  ['CALLEVENT', 'call'],
  // Plugin method names, resolved against Plugins/*.dll instead of @functions.
  ['CALLSHARP', 'sharp'],
  ['JUMP', 'jump'],
  ['TRYJUMP', 'jump'],
  ['TRYCCJUMP', 'jump'],
])

/** Statements that build the target name at run time; not resolvable statically. */
const FORMED_STATEMENTS: ReadonlySet<string> = new Set([
  'CALLFORM',
  'CALLFORMF',
  'TRYCALLFORM',
  'TRYCALLFORMF',
  'TRYCCALLFORM',
  'JUMPFORM',
  'TRYJUMPFORM',
  'TRYCCJUMPFORM',
  'GOTOFORM',
  'TRYGOTOFORM',
])

/** Statements that jump to a `$label` inside the current function. */
const LABEL_STATEMENTS: ReadonlySet<string> = new Set(['GOTO', 'TRYGOTO'])

/** Statements that open a raw-text block, terminated by `ENDDATA`. */
const RAW_BLOCK_OPENERS: ReadonlySet<string> = new Set(['PRINTDATA', 'STRDATA'])

/** Terminator of a raw-text block. */
const RAW_BLOCK_CLOSER = 'ENDDATA'

/** `#FUNCTION` / `#FUNCTIONS` attribute lines. */
const EXPRESSION_ATTRIBUTES: ReadonlyMap<string, SymbolDefinition['kind']> = new Map([
  ['#FUNCTION', 'expression-function'],
  ['#FUNCTIONS', 'expression-string-function'],
])

/**
 * First token of a `#` line, including the hash.
 *
 * {@link statementToken} starts at a letter, so it cannot classify a `#DIM` or
 * a `#FUNCTION`; sharp lines need their own reader.
 */
const SHARP_TOKEN = /^#([A-Za-z_][A-Za-z0-9_]*)/

/**
 * Read the `#` token of a sharp line.
 * @param content - logical line content, starting at `#`.
 * @returns the uppercased token including `#`, or an empty string.
 */
function sharpToken(content: string): string {
  const match = SHARP_TOKEN.exec(content)
  return match?.[1] === undefined ? '' : `#${match[1].toUpperCase()}`
}

/**
 * Characters that continue an identifier.
 *
 * Everything that is not whitespace, a bracket, a separator or an operator.
 * Deliberately broad so Japanese names survive; `.` is a delimiter because no
 * ERB identifier contains one and `1.5` must not become a name.
 */
const IDENTIFIER_CHAR = /[^\s()[\]{},+\-*/%<>=!&|^~:;"'.]/

/**
 * Read a function or label name.
 *
 * @param text - the part after `@` / `$`, or the operand of a call statement.
 * @returns the name, or an empty string when the next character already ends it.
 */
function readName(text: string): string {
  let end = 0
  while (end < text.length) {
    const char = text[end]!
    if (char === '(' || char === ',' || char === ' ' || char === '\t' || char === '\u3000') break
    end += 1
  }
  return text.slice(0, end)
}

/**
 * Read the declared parameter list of a function label.
 *
 * `@NAME(ARG:0, ARGS)` yields `['ARG:0', 'ARGS']`. A label without parentheses
 * declares no parameters. The list is informational: the index never type-checks
 * a call, it only reports what the definition asked for.
 *
 * @param content - the logical line, starting at `@`.
 * @returns parameter spellings in declaration order.
 */
function readParams(content: string): string[] {
  const open = content.indexOf('(')
  if (open < 0) return []
  const close = content.lastIndexOf(')')
  const body = content.slice(open + 1, close > open ? close : content.length)
  if (body.trim() === '') return []
  const params: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]!
    if (char === '(') depth += 1
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (char === ',' && depth === 0) {
      params.push(body.slice(start, index).trim())
      start = index + 1
    }
  }
  params.push(body.slice(start).trim())
  return params.filter(param => param !== '')
}

/**
 * Blank string literals and trailing `;` comments while keeping code.
 *
 * `;!;` and `;^;` are not comment starts — the engine keeps scanning past them —
 * so their payload survives. This mirrors the logical-line reader's rule at the
 * level of one line.
 *
 * @param text - one logical line.
 * @returns a same-length text where only code characters remain meaningful.
 */
function codeOnly(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      out += ' '
      continue
    }
    if (char === '"') {
      inString = true
      out += ' '
      continue
    }
    if (char === ';') {
      const marker = text.slice(index, index + 3)
      if (marker === ';!;' || marker === ';^;') {
        out += '   '
        index += 2
        continue
      }
      break
    }
    out += char
  }
  return out
}

/**
 * Emit every `NAME(` in an expression.
 *
 * Built-in functions land here too (`ABS(`, `GROUPMATCH(`). That is deliberate:
 * the index records candidates and resolves them at query time, so a name with
 * no user definition is reported as "built-in or external" instead of being
 * silently dropped by a built-in table that would go stale every Emuera release.
 *
 * @param text - code-only text.
 * @param emit - called once per candidate name, original case.
 */
function scanExpressionCalls(text: string, emit: (name: string) => void): void {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== '(') continue
    let start = index
    while (start > 0 && IDENTIFIER_CHAR.test(text[start - 1]!)) start -= 1
    if (start === index) continue
    const name = text.slice(start, index)
    // A numeric literal followed by a parenthesis is not a call.
    if (/^[0-9]/.test(name)) continue
    emit(name)
  }
}

/** Options for {@link extractFileSymbols}. */
export interface ExtractOptions extends LogicalScanOptions {
  /** Absolute path of the file. */
  path: string
  /** Path relative to the project root, used in every reported symbol. */
  relative: string
}

/**
 * Extract definitions and references from one decoded ERB/ERH text.
 *
 * @param text - decoded source text, BOM already stripped.
 * @param options - file identity plus the macro table for `[IF]`.
 * @returns symbols, references and the counters the index aggregates.
 */
export function extractFileSymbols(text: string, options: ExtractOptions): FileSymbols {
  // `[[name]]` becomes a numeric literal before lexing; blank it so the
  // brackets never look like syntax and the name never looks like a symbol.
  const prepared = text.includes('[[') ? text.replace(/\[\[[^\]]*\]\]/g, '0') : text
  const scan = scanLogicalLines(prepared, options)

  const functions: SymbolDefinition[] = []
  const labels: SymbolDefinition[] = []
  const macros: SymbolDefinition[] = []
  const references: SymbolReference[] = []

  /** Function whose attribute window is open. */
  let lastFunction: SymbolDefinition | undefined
  let attributeWindow = false
  /** Attribute seen before any label; applied to the next definition. */
  let pendingAttribute: SymbolDefinition['kind'] | undefined
  /** Owner of `$labels`, case-folded; empty outside any function. */
  let ownerKey = ''
  let ownerName = ''
  let rawBlock = false
  let codeLines = 0
  let formedCalls = 0

  const emitExpression = (name: string, line: number): void => {
    references.push({
      kind: 'expression',
      target: name.toUpperCase(),
      scope: '',
      path: options.path,
      file: options.relative,
      line,
      via: '',
    })
  }

  for (const line of scan.lines) {
    if (line.kind === 'function-label') {
      const name = readName(line.content.slice(1))
      if (name === '') {
        attributeWindow = false
        continue
      }
      const key = name.toUpperCase()
      const definition: SymbolDefinition = {
        name,
        key,
        kind: pendingAttribute ?? 'function',
        path: options.path,
        file: options.relative,
        line: line.startLine,
        params: readParams(line.content),
        owner: '',
      }
      pendingAttribute = undefined
      functions.push(definition)
      lastFunction = definition
      attributeWindow = true
      ownerKey = key
      ownerName = name
      rawBlock = false
      continue
    }

    if (line.kind === 'goto-label') {
      const name = readName(line.content.slice(1))
      if (name === '') continue
      labels.push({
        name,
        key: name.toUpperCase(),
        kind: 'label',
        path: options.path,
        file: options.relative,
        line: line.startLine,
        params: [],
        owner: ownerName,
      })
      attributeWindow = false
      continue
    }

    if (line.kind === 'sharp') {
      const token = sharpToken(line.content)
      const attribute = EXPRESSION_ATTRIBUTES.get(token)
      if (attribute !== undefined) {
        // Attributes belong to the label they follow, and only until the body
        // starts; one written before any label waits for the next definition.
        if (attributeWindow && lastFunction !== undefined) lastFunction.kind = attribute
        else pendingAttribute = attribute
        continue
      }
      if (token === '#DEFINE') {
        const name = readName(line.content.slice(token.length).trimStart())
        if (name !== '') {
          macros.push({
            name,
            key: name.toUpperCase(),
            kind: 'macro',
            path: options.path,
            file: options.relative,
            line: line.startLine,
            params: [],
            owner: '',
          })
        }
        continue
      }
      attributeWindow = false
      // `#DIM L = FOO(1)` may initialise from a function call.
      if (!rawBlock) scanExpressionCalls(codeOnly(line.content), name => emitExpression(name, line.startLine))
      continue
    }

    // ---- code ----
    const token = statementToken(line.content)
    if (token === undefined) continue
    if (rawBlock) {
      if (token === RAW_BLOCK_CLOSER) rawBlock = false
      continue
    }
    if (RAW_BLOCK_OPENERS.has(token)) {
      rawBlock = true
      continue
    }
    codeLines += 1

    const functionKind = FUNCTION_STATEMENTS.get(token)
    if (functionKind !== undefined) {
      const rest = line.content.slice(token.length).replace(/^[\s\u3000]+/, '')
      const name = readName(rest)
      if (name !== '' && !name.includes('{') && !name.includes('%')) {
        references.push({
          kind: functionKind,
          target: name.toUpperCase(),
          scope: '',
          path: options.path,
          file: options.relative,
          line: line.startLine,
          via: token,
        })
      }
      // Arguments may themselves call functions: `CALL FOO(BAR(1))`.
      scanExpressionCalls(codeOnly(rest.slice(name.length)), expr => emitExpression(expr, line.startLine))
      attributeWindow = false
      continue
    }

    if (FORMED_STATEMENTS.has(token)) {
      formedCalls += 1
      attributeWindow = false
      continue
    }

    if (LABEL_STATEMENTS.has(token)) {
      const rest = line.content.slice(token.length).replace(/^[\s\u3000]+/, '')
      const name = readName(rest)
      if (name !== '' && !name.includes('{') && !name.includes('%')) {
        references.push({
          kind: 'goto',
          target: name.toUpperCase(),
          scope: ownerKey,
          path: options.path,
          file: options.relative,
          line: line.startLine,
          via: token,
        })
      }
      scanExpressionCalls(codeOnly(rest.slice(name.length)), expr => emitExpression(expr, line.startLine))
      attributeWindow = false
      continue
    }

    attributeWindow = false
    // Raw print text carries characters, not syntax.
    if (isRawTextStatement(token)) continue
    scanExpressionCalls(codeOnly(line.content), name => emitExpression(name, line.startLine))
  }

  return { functions, labels, macros, references, codeLines, formedCalls, issues: scan.issues.length }
}
