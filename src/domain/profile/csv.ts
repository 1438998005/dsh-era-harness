/**
 * Enumeration-file parsing (`.als` / `.csv`).
 *
 * Ported from `era-harness-core/src/profile/csv.ts`. A `.csv` here is an enum
 * table, not data: only the first two columns are the id and the display name —
 * later columns belong to unrelated systems (e.g. item prices).
 *
 * @module dsh-era-harness/domain/profile/csv
 */

import type { AlsEntry } from './types.ts'

/**
 * Parse a `.als` enumeration (`ID,名称`, `;`/`#` comments).
 * @param text - decoded file text.
 * @returns the rows, in file order.
 */
export function parseAlsEntries(text: string): AlsEntry[] {
  const out: AlsEntry[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith(';') || line.startsWith('#')) continue
    const comma = line.indexOf(',')
    if (comma < 0) continue
    const idRaw = line.slice(0, comma).trim()
    const name = line.slice(comma + 1).trim()
    if (name === '') continue
    out.push({ id: /^\d+$/.test(idRaw) ? Number(idRaw) : null, name })
  }
  return out
}

/**
 * Split one CSV row into fields, honouring quoted commas and doubled quotes.
 * The profile only needs the first two fields, but a display name such as
 * `"name, with comma"` must not be cut at the comma inside the quotes.
 *
 * @param line - one physical CSV line.
 * @returns the fields in order.
 */
function splitCsvFields(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? ''
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        current += char
      }
    } else if (char === ',') {
      fields.push(current)
      current = ''
    } else if (char === '"' && current.trim() === '') {
      current = ''
      quoted = true
    } else {
      current += char
    }
  }
  fields.push(current)
  return fields
}

/**
 * Parse an enumeration `.csv`, keeping only the first two columns.
 * @param text - decoded file text.
 * @returns the rows, in file order.
 */
export function parseCsvEntries(text: string): AlsEntry[] {
  const out: AlsEntry[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith(';') || line.startsWith('#')) continue
    const fields = splitCsvFields(line)
    if (fields.length < 2) continue
    const idRaw = (fields[0] ?? '').trim()
    const name = (fields[1] ?? '').trim()
    if (name === '') continue
    out.push({ id: /^\d+$/.test(idRaw) ? Number(idRaw) : null, name })
  }
  return out
}
