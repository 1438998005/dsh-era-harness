/**
 * DIM header parsing.
 *
 * Ported from `era-harness-core/src/profile/dim.ts`. `DIM.ERH` / `DIM_als.ERH`
 * hold the `#DIM CONST` definitions that carry the variant name and versions.
 *
 * @module dsh-era-harness/domain/profile/dim
 */

import type { DimConstant, DimInfo } from './types.ts'

const DIM_LINE_RE = /^#DIMS?\s+(.*)$/
const CONST_BODY_RE = /^CONST\s+(\S+)\s*(?:=\s*(.*))?$/

/**
 * Parse one DIM header file.
 * @param text - decoded file text.
 * @param file - file name, echoed back in the result.
 * @returns the constants and the total `#DIM`/`#DIMS` line count.
 */
export function parseDimFile(text: string, file: string): DimInfo {
  const constants: DimConstant[] = []
  let dimCount = 0
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    const m = DIM_LINE_RE.exec(line)
    if (!m) continue
    dimCount++
    const body = m[1] ?? ''
    if (!/^CONST\b/.test(body)) continue
    const cm = CONST_BODY_RE.exec(body)
    if (!cm) continue
    const c: DimConstant = { name: cm[1] ?? '' }
    const value = (cm[2] ?? '').trim()
    if (value !== '') c.value = value
    constants.push(c)
  }
  return { file, constants, dimCount }
}
