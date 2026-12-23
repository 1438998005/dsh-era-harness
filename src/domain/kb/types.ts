/**
 * Types for the workspace-scoped "专属知识库" (personal knowledge base).
 *
 * One knowledge base is a directory under `<workspaceRoot>/.era-harness/knowledge/<slug>/`
 * containing `kb.json`, an index markdown file, and optional shard `.md` files.
 * The index is injected into the Era prompt as a reference, never as a rule.
 *
 * @module dsh-era-harness/domain/kb/types
 */

/** One shard declaration inside `kb.json`. */
export interface KbShard {
  /** Single markdown filename inside the knowledge-base directory. */
  file: string
  /** Optional short title. */
  title?: string
}

/** Parsed `kb.json` manifest. */
export interface KbManifest {
  /** Human-readable name (Chinese allowed). */
  name: string
  /** Single markdown filename for the index; defaults to `index.md`. */
  indexFile: string
  /** Declared shard files. */
  shards: KbShard[]
  /** Game version recorded when the base was built. */
  gameVersion?: string
  /** ISO timestamp of the last update. */
  updatedAt?: string
  /** Disabled bases are skipped by list/injection; missing means enabled. */
  enabled: boolean
}

/** One listing row. */
export interface KbListItem {
  slug: string
  name: string
  enabled: boolean
  shards: string[]
  updatedAt?: string
  gameVersion?: string
  indexBytes: number
  error?: string
}

/** Result of reading a knowledge-base markdown file. */
export interface KbReadResult {
  slug: string
  name: string
  file: string
  text: string
  startLine: number
  totalLines: number
  returnedLines: number
  truncated: boolean
  bytes: number
}

/** Result of scaffolding a new knowledge base. */
export interface KbScaffoldResult {
  slug: string
  dir: string
  manifest: KbManifest
  files: string[]
}

/** Typed domain error with a stable code. */
export class KbError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'KbError'
    this.code = code
  }
}

/** Stable error codes surfaced by kb tools. */
export const KB_ERROR_CODES = {
  BAD_NAME: 'ERA_KB_BAD_NAME',
  BAD_SLUG: 'ERA_KB_BAD_SLUG',
  BAD_WORKSPACE: 'ERA_KB_BAD_WORKSPACE',
  NO_WORKSPACE: 'ERA_KB_NO_WORKSPACE',
  EXISTS: 'ERA_KB_EXISTS',
  NOT_FOUND: 'ERA_KB_NOT_FOUND',
  BAD_FILE: 'ERA_KB_BAD_FILE',
  FILE_NOT_FOUND: 'ERA_KB_FILE_NOT_FOUND',
  FILE_TOO_LARGE: 'ERA_KB_FILE_TOO_LARGE',
  CORRUPT: 'ERA_KB_CORRUPT',
  IO: 'ERA_KB_IO',
} as const