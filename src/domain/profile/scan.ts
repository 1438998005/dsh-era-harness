/**
 * Project tree scanning and encoding sampling.
 *
 * Ported from `era-harness-core/src/profile/scan.ts`. Sampling reads only a file
 * head, so profiling a 5000-file tree stays cheap; the head is cut back to a line
 * boundary because a split inside a multi-byte character would make the strict
 * UTF-8 check fail and mislabel a UTF-8 file as CP932.
 *
 * @module dsh-era-harness/domain/profile/scan
 */

import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { detectEncoding } from '../encoding.ts'
import type { DirectoryInfo, EncodingKind, EncodingSample, ErbTreeScan } from './types.ts'

/**
 * Walk `ERB/`, aggregating counts per top-level segment and collecting ERB paths.
 * @param erbRoot - absolute `ERB` directory.
 * @returns files, per-segment directory info and total bytes.
 */
export async function scanErbTree(erbRoot: string): Promise<ErbTreeScan> {
  const buckets = new Map<string, { fileCount: number; erbCount: number }>()
  const files: string[] = []
  let totalBytes = 0

  async function walk(dir: string, top: string | null): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, top ?? entry.name)
      } else if (entry.isFile()) {
        const segment = top ?? '(root)'
        const bucket = buckets.get(segment) ?? { fileCount: 0, erbCount: 0 }
        bucket.fileCount++
        buckets.set(segment, bucket)
        if (entry.name.toUpperCase().endsWith('.ERB')) {
          bucket.erbCount++
          files.push(full)
        }
        try {
          totalBytes += (await stat(full)).size
        } catch {
          /* the file vanished mid-walk: ignore */
        }
      }
    }
  }

  await walk(erbRoot, null)
  const directories: DirectoryInfo[] = [...buckets.entries()]
    .map(([name, bucket]) => ({ name, ...bucket }))
    .sort((a, b) => b.fileCount - a.fileCount)
  return { files, directories, totalBytes }
}

/**
 * Count files with one of the given extensions, recursively.
 * @param dir - directory to walk.
 * @param exts - upper-case suffixes, e.g. `['.CSV']`.
 * @returns the file count; missing directories count zero.
 */
export async function countFilesByExt(dir: string, exts: readonly string[]): Promise<number> {
  let count = 0
  async function walk(current: string): Promise<void> {
    let entries
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile() && exts.some(x => entry.name.toUpperCase().endsWith(x))) count++
    }
  }
  await walk(dir)
  return count
}

/**
 * Map a byte sequence to a profile encoding bucket.
 * @param buffer - raw bytes.
 * @returns the bucket name.
 */
export function detectEncodingKind(buffer: Uint8Array): EncodingKind {
  switch (detectEncoding(buffer).encoding) {
    case 'utf-8-bom':
      return 'utf8Bom'
    case 'utf-8':
      return 'utf8'
    case 'cp932':
      return 'cp932'
    default:
      return 'unknown'
  }
}

async function detectHeadEncoding(file: string): Promise<EncodingKind> {
  const handle = await open(file, 'r')
  try {
    const { size } = await handle.stat()
    if (size <= 1024) return detectEncodingKind(await handle.readFile())
    const buffer = Buffer.alloc(1024)
    const { bytesRead } = await handle.read(buffer, 0, 1024, 0)
    const chunk = buffer.subarray(0, bytesRead)
    const lastBreak = chunk.lastIndexOf(0x0a)
    const head = lastBreak >= 0 ? chunk.subarray(0, lastBreak + 1) : chunk
    return detectEncodingKind(head)
  } finally {
    await handle.close()
  }
}

/**
 * Sample ERB encodings at even intervals.
 * @param files - ERB paths, in walk order.
 * @param sampleCount - how many files to inspect.
 * @returns counts per encoding bucket.
 */
export async function sampleErbEncodings(files: readonly string[], sampleCount: number): Promise<EncodingSample> {
  const sample: EncodingSample = { sampledFiles: 0, utf8Bom: 0, utf8: 0, cp932: 0, unknown: 0 }
  if (files.length === 0 || sampleCount <= 0) return sample
  const step = Math.max(1, Math.floor(files.length / sampleCount))
  const picked: string[] = []
  for (let i = 0; i < files.length && picked.length < sampleCount; i += step) {
    const file = files[i]
    if (file !== undefined) picked.push(file)
  }
  for (const file of picked) {
    try {
      sample[await detectHeadEncoding(file)]++
      sample.sampledFiles++
    } catch {
      /* unreadable sample: not counted */
    }
  }
  return sample
}
