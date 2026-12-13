/**
 * Process-wide registry for live CliDebug engine sessions.
 *
 * The dsh job registry owns the visible background job; this map only keeps the
 * protocol session reachable by later `era_game_control` calls. Sessions are
 * removed when their child exits, and their listeners are detached.
 *
 * @module dsh-era-harness/domain/engine/sessions
 */

import { resolve, normalize } from 'node:path'
import type { CliDebugSession } from './clidebug.ts'

/** Window state cached on a live session. */
export type EngineWindowState = 'visible' | 'hidden' | 'unsupported' | 'failed'

/** One live session attached to a dsh background job. */
export interface ActiveEraSession {
  /** Job id returned by `ctx.jobs.start`. */
  jobId: string
  /** Live protocol session. */
  session: CliDebugSession
  /** Absolute engine executable path. */
  exePath: string
  /** Engine file name, used in compact status output. */
  exeName: string
  /** Epoch milliseconds when the session was registered. */
  startedAt: number
  /** Win32 window state after the optional hide attempt. */
  window?: EngineWindowState | undefined
  /** Reason when hiding failed, or a short note when unsupported. */
  windowDetail?: string | undefined
}

const sessions = new Map<string, ActiveEraSession>()
const exeIndex = new Map<string, string>()

function exeKey(exePath: string): string {
  return normalize(resolve(exePath)).toLowerCase()
}

/** Register one session and claim its engine path. */
export function registerSession(entry: ActiveEraSession): void {
  sessions.set(entry.jobId, entry)
  exeIndex.set(exeKey(entry.exePath), entry.jobId)
  void entry.session.waitForExit().then(() => {
    if (sessions.get(entry.jobId) === entry) removeSession(entry.jobId)
  })
}

/** Return the requested session, or the only active one when no job id is supplied. */
export function activeSession(jobId?: string): ActiveEraSession | undefined {
  if (jobId !== undefined && jobId !== '') return sessions.get(jobId)
  const values = [...sessions.values()]
  return values.length === 1 ? values[0] : undefined
}

/** Whether an engine is already running. */
export function activeJobForExe(exePath: string): string | undefined {
  return exeIndex.get(exeKey(exePath))
}

/** Remove and detach one session. */
export function removeSession(jobId: string): ActiveEraSession | undefined {
  const entry = sessions.get(jobId)
  if (!entry) return undefined
  sessions.delete(jobId)
  exeIndex.delete(exeKey(entry.exePath))
  entry.session.dispose()
  return entry
}

/** All active sessions, newest registered last. */
export function listSessions(): readonly ActiveEraSession[] {
  return [...sessions.values()]
}
