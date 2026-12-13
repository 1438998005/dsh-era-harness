/**
 * Line-range editing of ERB source text.
 *
 * The edit model is deliberately narrow: replace `lineCount` existing lines
 * starting at `startLine` with a block of text (`lineCount: 0` inserts). Anything
 * looser — fuzzy matching, whole-file rewrite — risks touching lines the model
 * never read, and ERB files carry dialogue the author cares about.
 *
 * All arithmetic happens on the decoded text; encoding is restored later by
 * {@link ../encode.ts}, so this module never sees bytes.
 *
 * @module dsh-era-harness/domain/edit-erb
 */

import { detectEol, eolText } from './encode.ts'
import type { EolKind } from './encode.ts'
import { lineStarts } from './read-erb.ts'

/** A planned edit, before anything is written. */
export interface LineEditPlan {
  /** The full text after the edit. */
  text: string
  /** 1-based first line replaced (or the insertion point). */
  startLine: number
  /** 1-based last line replaced; 0 for a pure insertion. */
  endLine: number
  /** How many existing lines the edit removes. */
  replacedLines: number
  /** How many lines the edit introduces. */
  insertedLines: number
  /** Lines before the edit (same numbering as `era_read_erb`). */
  totalLinesBefore: number
  /** Lines after the edit. */
  totalLinesAfter: number
  /** Dominant line ending of the source. */
  eol: EolKind
}

/** Edit request that failed validation. */
export class EraEditRangeError extends Error {
  readonly code = 'ERA_EDIT_RANGE'
  constructor(message: string) {
    super(message)
    this.name = 'EraEditRangeError'
  }
}

/**
 * Split replacement text into lines, regardless of the separators used.
 * @param replacement - text as the model sent it.
 * @returns the lines, without a trailing empty line caused by a final newline.
 */
function splitReplacement(replacement: string): string[] {
  if (replacement === '') return []
  const lines = replacement.split(/\r\n|\n|\r/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * Plan a line-range replacement.
 * @param source - current decoded text (BOM excluded).
 * @param startLine - 1-based first line to replace; `totalLines + 1` appends.
 * @param lineCount - how many existing lines to replace; 0 inserts.
 * @param replacement - replacement text, any line endings.
 * @returns the edit plan.
 * @throws EraEditRangeError when the range is outside the file.
 */
export function planLineEdit(
  source: string,
  startLine: number,
  lineCount: number,
  replacement: string,
): LineEditPlan {
  const starts = lineStarts(source)
  const totalLinesBefore = starts.length
  const from = Math.floor(startLine)
  const count = Math.floor(lineCount)

  if (!Number.isFinite(from) || from < 1) throw new EraEditRangeError('startLine must be 1 or greater')
  if (!Number.isFinite(count) || count < 0) throw new EraEditRangeError('lineCount must be 0 or greater')
  if (totalLinesBefore === 0) {
    if (from !== 1 || count !== 0) {
      throw new EraEditRangeError('the file is empty; only startLine 1 with lineCount 0 can insert')
    }
  } else {
    if (from > totalLinesBefore + 1) {
      throw new EraEditRangeError(`startLine ${from} is past the end (${totalLinesBefore} lines)`)
    }
    if (from - 1 + count > totalLinesBefore) {
      throw new EraEditRangeError(
        `lineCount ${count} from line ${from} runs past the end (${totalLinesBefore} lines)`,
      )
    }
  }

  const eol = detectEol(source)
  const separator = eolText(eol)
  const newLines = splitReplacement(replacement)

  const begin = totalLinesBefore === 0 ? 0 : starts[from - 1] ?? source.length
  const atTail = from - 1 + count >= totalLinesBefore
  const end = atTail ? source.length : starts[from - 1 + count] ?? source.length

  // Appending to a file whose last line has no line ending must add one first,
  // otherwise the new text would be glued onto the old last line.
  const appendWithoutEol = count === 0
    && from === totalLinesBefore + 1
    && totalLinesBefore > 0
    && !/[\r\n]$/.test(source)

  let segment = newLines.join(separator)
  const sourceEndsWithEol = /[\r\n]$/.test(source)
  if (appendWithoutEol && newLines.length > 0) segment = separator + segment
  if (newLines.length > 0 && (atTail ? sourceEndsWithEol || end < source.length : true)) {
    segment += separator
  }

  const text = source.slice(0, begin) + segment + source.slice(end)
  return {
    text,
    startLine: from,
    endLine: count === 0 ? 0 : from + count - 1,
    replacedLines: count,
    insertedLines: newLines.length,
    totalLinesBefore,
    totalLinesAfter: lineStarts(text).length,
    eol,
  }
}
