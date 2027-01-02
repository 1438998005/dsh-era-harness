/**
 * Process-wide registry for live CliDebug engine sessions.
 *
 * The dsh job registry owns the visible background job; this map only keeps the
 * protocol session reachable by later `era_game_control` calls. Sessions are
 * removed when their child exits, and their listeners are detached.
 *
 * Sessions record the owning dsh agent so one agent cannot steer another
 * agent's engine. A single agent may own at most {@link MAX_SESSIONS_PER_AGENT}
 * live sessions; cleanup hooks (`agent/disposed`, plugin unload) stop them.
 *
 * @module dsh-era-harness/domain/engine/sessions
 */

import { resolve, normalize } from 'node:path'
import type { CliDebugSession } from './clidebug.ts'

/** Window state cached on a live session. */
export type EngineWindowState = 'visible' | 'hidden' | 'unsupported' | 'failed'

/** Last live state observed for a session. */
export interface EngineLiveState {
  /** Engine state string (`WaitInput`, `Initializing`, …). */
  state: string
  /** Whether the engine is waiting for player input. */
  isWaitInput: boolean
  /** Input kind (`EnterKey`, `StringValue`, …), when reported. */
  inputType?: string | undefined
  /** ISO timestamp of this read. */
  readAt: string
}

/** One live session attached to a dsh background job. */
export interface ActiveEraSession {
  /** Job id returned by `ctx.jobs.start`. */
  jobId: string
  /** Owning dsh agent id, when the start call ran inside an agent. */
  agentId?: string | undefined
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
  /** Event sequence consumed by the last control call (unread-event guard). */
  lastControlSeq?: number | undefined
  /** Stdout byte offset already returned by incremental control output. */
  outputOffset?: number | undefined
  /** Last live state read, used as the baseline for `moved`. */
  lastState?: EngineLiveState | undefined
}

/** Maximum live engine sessions one agent may own at once. */
export const MAX_SESSIONS_PER_AGENT = 3

/** Result of resolving which session a control call targets. */
export type SessionResolution =
  | { ok: true; entry: ActiveEraSession }
  | { ok: false; reason: 'none' | 'missing' | 'multiple' | 'forbidden'; available: string[] }

const sessions = new Map<string, ActiveEraSession>()
const exeIndex = new Map<string, string>()

function exeKey(exePath: string): string {
  return normalize(resolve(exePath)).toLowerCase()
}

/** Register one session and claim its engine path. */
export function registerSession(entry: ActiveEraSession): void {
  if (entry.lastControlSeq === undefined) entry.lastControlSeq = entry.session.eventSeq()
  sessions.set(entry.jobId, entry)
  exeIndex.set(exeKey(entry.exePath), entry.jobId)
  void entry.session.waitForExit().then(() => {
    if (sessions.get(entry.jobId) === entry) removeSession(entry.jobId)
  })
}

function ownedBy(entry: ActiveEraSession, agentId?: string): boolean {
  return agentId === undefined || entry.agentId === undefined || entry.agentId === agentId
}

/**
 * Resolve the session a control call targets.
 *
 * With a `jobId`, only that session is considered (and only when it belongs to
 * the caller). Without one, a single visible session is selected; zero or
 * several yield a failure that lists the available ids.
 */
export function resolveSession(agentId: string | undefined, jobId?: string): SessionResolution {
  const visible = [...sessions.values()].filter(entry => ownedBy(entry, agentId))
  const available = visible.map(entry => entry.jobId)
  if (jobId !== undefined && jobId !== '') {
    const entry = sessions.get(jobId)
    if (!entry) return { ok: false, reason: 'missing', available }
    if (!ownedBy(entry, agentId)) return { ok: false, reason: 'forbidden', available }
    return { ok: true, entry }
  }
  if (visible.length === 0) return { ok: false, reason: 'none', available: [] }
  if (visible.length > 1) return { ok: false, reason: 'multiple', available }
  return { ok: true, entry: visible[0]! }
}

/**
 * Back-compatible lookup: without `agentId` it ignores ownership; without a
 * job id it returns the only active session.
 */
export function activeSession(jobId?: string, agentId?: string): ActiveEraSession | undefined {
  const resolution = resolveSession(agentId, jobId)
  return resolution.ok ? resolution.entry : undefined
}

/** Whether an engine is already running. */
export function activeJobForExe(exePath: string): string | undefined {
  return exeIndex.get(exeKey(exePath))
}

/** Sessions visible to one agent (sessions without an owner stay visible). */
export function sessionsForAgent(agentId: string | undefined): ActiveEraSession[] {
  return [...sessions.values()].filter(entry => ownedBy(entry, agentId))
}

/** Sessions strictly owned by one agent, used for the per-agent quota. */
export function sessionsOwnedBy(agentId: string): ActiveEraSession[] {
  return [...sessions.values()].filter(entry => entry.agentId === agentId)
}

/** Number of live sessions owned by one agent. */
export function countSessionsForAgent(agentId: string): number {
  let count = 0
  for (const entry of sessions.values()) if (entry.agentId === agentId) count += 1
  return count
}

/** Remove and detach one session. */
export function removeSession(jobId: string): ActiveEraSession | undefined {
  const entry = sessions.get(jobId)
  if (!entry) return undefined
  sessions.delete(jobId)
  const key = exeKey(entry.exePath)
  if (exeIndex.get(key) === jobId) exeIndex.delete(key)
  entry.session.dispose()
  return entry
}

function detach(jobId: string): ActiveEraSession | undefined {
  const entry = sessions.get(jobId)
  if (!entry) return undefined
  sessions.delete(jobId)
  const key = exeKey(entry.exePath)
  if (exeIndex.get(key) === jobId) exeIndex.delete(key)
  return entry
}

function stopEntries(entries: readonly ActiveEraSession[], graceMs: number): string[] {
  const stopped: string[] = []
  for (const entry of entries) {
    if (detach(entry.jobId) === undefined) continue
    stopped.push(entry.jobId)
    void entry.session.quit(graceMs).catch(() => {}).finally(() => entry.session.dispose())
  }
  return stopped
}

/** Gracefully stop every live session owned by one agent (agent disposal). */
export function stopSessionsForAgent(agentId: string, graceMs = 1_000): string[] {
  return stopEntries([...sessions.values()].filter(entry => entry.agentId === agentId), graceMs)
}

/** Gracefully stop every live session (plugin unload). */
export function stopAllSessions(graceMs = 1_000): string[] {
  return stopEntries([...sessions.values()], graceMs)
}

/** All active sessions, newest registered last. */
export function listSessions(): readonly ActiveEraSession[] {
  return [...sessions.values()]
}
