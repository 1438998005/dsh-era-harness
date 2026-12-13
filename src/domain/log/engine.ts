/**
 * Emuera engine header parsing.
 *
 * Ported from `era-harness-core/src/log/engine.ts`.
 *
 * @module dsh-era-harness/domain/log/engine
 */

import type { EngineInfo } from './types.ts'

const ENGINE_RE = /^Emuera\.NET\s+SkiaSharp\s+(\d+)\+v(\d+)\+EMv(\d+)\+EEv(\d+)\+Skiav([\d.]+)/

/**
 * Parse an `Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav16` version line.
 * @param raw - the header line.
 * @returns structured engine info, or null when the line is not an Emuera line.
 */
export function parseEngineInfo(raw: string): EngineInfo | null {
  const line = raw.trim()
  if (!line.startsWith('Emuera')) return null
  const m = ENGINE_RE.exec(line)
  if (!m) return { flavor: 'unknown', raw: line }
  const [, base, runtime, em, ee, skia] = m
  return {
    flavor: 'skia',
    raw: line,
    ...(base === undefined ? {} : { base }),
    runtime: `v${runtime}`,
    em: `v${em}`,
    ee: `v${ee}`,
    skia: `v${skia}`,
  }
}
