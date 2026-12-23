/**
 * Shared fixtures for updater tests: temp game/upstream trees, fake upstream
 * state, and a tiny zero-dependency `.tar.gz` builder.
 */

import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { SourceFileInfo, UpdateStateV2 } from '../src/domain/update/types.ts'

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

export async function tempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix))
}

export async function cleanupDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}

export async function writeTree(root: string, files: Record<string, string | Buffer>): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, ...rel.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content)
  }
}

export function sourceMapOf(files: Record<string, string | Buffer>): Map<string, SourceFileInfo> {
  const map = new Map<string, SourceFileInfo>()
  for (const rel of Object.keys(files).sort((a, b) => a.localeCompare(b))) {
    const content = files[rel]!
    const data = typeof content === 'string' ? Buffer.from(content, 'utf8') : content
    map.set(rel, { path: rel, size: data.length, sha256: sha256(data) })
  }
  return map
}

export function makeState(
  files: Record<string, string | Buffer>,
  options: { sourcePath?: string; gameVersion?: string; appliedAt?: string } = {},
): UpdateStateV2 {
  const map = sourceMapOf(files)
  const records: UpdateStateV2['files'] = {}
  for (const [rel, info] of map) records[rel] = { size: info.size, sha256: info.sha256 }
  const state: UpdateStateV2 = {
    schemaVersion: 2,
    canonVersion: 1,
    source: { kind: 'dir', path: options.sourcePath ?? '/tmp/upstream-fixture' },
    appliedAt: options.appliedAt ?? '2026-12-20T00:00:00.000Z',
    files: records,
  }
  if (options.gameVersion !== undefined) state.gameVersion = options.gameVersion
  return state
}

export interface TarFixtureEntry {
  path: string
  content?: string | Buffer
  type?: 'file' | 'dir'
  typeflag?: string
}

function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 1, '0')}\0`
}

function tarHeader(name: string, size: number, typeflag: string): Buffer {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write(octal(0o644, 8), 100, 7, 'ascii')
  header.write(octal(0, 8), 108, 7, 'ascii')
  header.write(octal(0, 8), 116, 7, 'ascii')
  header.write(octal(size, 12), 124, 11, 'ascii')
  header.write(octal(0, 12), 136, 11, 'ascii')
  bufferWrite(header, '        ', 148)
  header[156] = typeflag.charCodeAt(0)
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')
  return header
}

function bufferWrite(target: Buffer, text: string, offset: number): void {
  target.write(text, offset, text.length, 'ascii')
}

/** Build an uncompressed tar image from entries. */
export function buildTar(entries: readonly TarFixtureEntry[]): Buffer {
  const chunks: Buffer[] = []
  for (const entry of entries) {
    const type = entry.type ?? 'file'
    if (type === 'dir') {
      const name = entry.path.endsWith('/') ? entry.path : `${entry.path}/`
      chunks.push(tarHeader(name, 0, entry.typeflag ?? '5'))
      continue
    }
    const data = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : (entry.content ?? Buffer.alloc(0))
    chunks.push(tarHeader(entry.path, data.length, entry.typeflag ?? '0'))
    if (data.length > 0) chunks.push(data)
    const padding = (512 - (data.length % 512)) % 512
    if (padding > 0) chunks.push(Buffer.alloc(padding))
  }
  chunks.push(Buffer.alloc(1024))
  return Buffer.concat(chunks)
}

/** Build gzip-compressed `.tar.gz` bytes. */
export function buildTarGz(entries: readonly TarFixtureEntry[]): Buffer {
  return gzipSync(buildTar(entries))
}