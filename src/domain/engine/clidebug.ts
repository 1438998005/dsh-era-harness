/**
 * CliDebug engine session and engine discovery for realtime Emuera debugging.
 *
 * The protocol is JSON Lines over stdin/stdout: one `hello` handshake, then
 * asynchronous `out` / `wait` / `state` / `dialog` events and matched `result`
 * replies. This domain layer owns the child process, JSON framing, request
 * pairing, and bounded snapshots. Tool layers decide approval, job registration,
 * and the model-facing schema.
 *
 * @module dsh-era-harness/domain/engine
 */

import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { HarnessError } from '@deepseek-ai/dsh-llm'

/** Stable failure codes surfaced to the model. */
export const ERA_ENGINE_ERROR_CODES = {
  ENGINE_NOT_FOUND: 'ERA_ENGINE_NOT_FOUND',
  ENGINE_UNSUPPORTED: 'ERA_ENGINE_UNSUPPORTED',
  LAUNCH_FAILED: 'ERA_ENGINE_LAUNCH_FAILED',
  HANDSHAKE_TIMEOUT: 'ERA_ENGINE_HANDSHAKE_TIMEOUT',
  SESSION_ENDED: 'ERA_ENGINE_SESSION_ENDED',
  COMMAND_TIMEOUT: 'ERA_ENGINE_COMMAND_TIMEOUT',
  COMMAND_FAILED: 'ERA_ENGINE_COMMAND_FAILED',
  SELFTEST_PROGRESS_NOT_ALLOWED: 'ERA_SELFTEST_PROGRESS_NOT_ALLOWED',
  SELFTEST_ISOLATION_FAILED: 'ERA_SELFTEST_ISOLATION_FAILED',
} as const

/** An engine process failure. */
export class EraEngineError extends HarnessError {
  /**
   * @param message - human-readable cause.
   * @param code - stable machine code.
   * @param options - optional cause.
   */
  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message.startsWith(`[${code}]`) ? message : `[${code}] ${message}`, code, options)
  }
}

/** One protocol event emitted by Emuera. */
export interface CliDebugEvent {
  type: string
  [key: string]: unknown
}

/** Sequence number attached to one retained event (0 when absent). */
export function eventSeqOf(event: CliDebugEvent): number {
  const seq = event.seq
  return typeof seq === 'number' && Number.isFinite(seq) ? seq : 0
}

/** Whether an error is a command timeout (as opposed to a failed command or ended session). */
export function isCommandTimeout(error: unknown): boolean {
  return error instanceof EraEngineError && error.code === ERA_ENGINE_ERROR_CODES.COMMAND_TIMEOUT
}

/** The initial handshake event. */
export interface CliDebugHello {
  type: 'hello'
  protocol?: number
  version?: string
  pid?: number
}

/** Discovered Emuera executable. */
export interface EngineCandidate {
  /** Absolute exe path. */
  filePath: string
  /** File name. */
  fileName: string
  /** Byte size. */
  sizeBytes: number
  /** Last-modified epoch milliseconds. */
  mtimeMs: number
  /** Major version parsed from the file name, when present. */
  majorVersion?: number
}

/** One retained engine output chunk. */
interface OutputChunk {
  text: string
  bytes: number
  at: number
}

/** Bounded non-consuming output ring for one stdout/stderr channel. */
interface OutputRing {
  chunks: OutputChunk[]
  discarded: number
}

/** Non-consuming read returned to the dsh job registry. */
export interface EngineSourceRead {
  text: string
  nextOffset: number
  lossy: boolean
  spillPath?: string
}

/** Pull source used by a dsh background job. */
export interface EngineOutputSource {
  channel?: 'stdout' | 'stderr'
  read(fromByte: number): EngineSourceRead
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf8', { fatal: false })
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000
const READY_TIMEOUT_MS = 10_000
const DEFAULT_COMMAND_TIMEOUT_MS = 20_000
const QUIT_GRACE_MS = 15_000
const MAX_RETAINED_EVENTS = 2_000
const MAX_OUTPUT_BYTES_PER_CHANNEL = 1_048_576
const MAX_PARTIAL_LINE_CHARS = 1_048_576
const PARTIAL_LINE_KEEP_CHARS = 1_000
const SCAN_DEPTH = 2
const MAX_CANDIDATES = 50
const ENGINE_NAME_RE = /^emuera.*\.exe$/i
const ENGINE_EXCLUDE_RE = /\.vshost\.|\.config$|\.pdb$|\.xml$|\.manifest$/i
const NOISE_DIR_RE = /^\.|^node_modules$/i

/** Parse the major Emuera version from a file name (`...V17.2...exe` → 17). */
export function engineMajorVersion(fileName: string): number {
  const match = /v(\d+)/i.exec(fileName)
  return match ? Number.parseInt(match[1] ?? '0', 10) : 0
}

/** CliDebug was introduced in engine 15. */
export function supportsCliDebug(fileName: string): boolean {
  return engineMajorVersion(fileName) >= 15
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/** Decode the last `maxBytes` bytes without starting inside a UTF-8 sequence. */
function decodeTail(bytes: Uint8Array, maxBytes: number): string {
  let start = Math.max(0, bytes.byteLength - maxBytes)
  while (start < bytes.byteLength && (bytes[start]! & 0xc0) === 0x80) start += 1
  return decoder.decode(bytes.subarray(start))
}

/** Join the newest lines that fit under a byte cap; clip an oversized newest line to its tail. */
function joinTail(lines: readonly string[], cap: number): string {
  const kept: string[] = []
  let used = 0
  let truncated = false
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const text = lines[index] ?? ''
    const bytes = encoder.encode(text)
    if (kept.length === 0 && bytes.byteLength > cap) {
      const tail = decodeTail(bytes, cap)
      kept.push(tail)
      used += encoder.encode(tail).byteLength
      truncated = true
      continue
    }
    const separator = kept.length === 0 ? 0 : 1
    if (used + separator + bytes.byteLength > cap) {
      truncated = true
      break
    }
    kept.push(text)
    used += separator + bytes.byteLength
  }
  kept.reverse()
  return truncated ? `…\n${kept.join('\n')}` : kept.join('\n')
}

/**
 * Discover Emuera executables under one project root.
 *
 * The scan is shallow: the engine lives at the project root or one nearby
 * version directory. Hidden directories and dependency trees are skipped.
 */
export async function listEngineCandidates(root: string): Promise<EngineCandidate[]> {
  const found: EngineCandidate[] = []
  const seen = new Set<string>()

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > SCAN_DEPTH || found.length >= MAX_CANDIDATES) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!NOISE_DIR_RE.test(entry.name)) await walk(fullPath, depth + 1)
        continue
      }
      if (!entry.isFile() || !ENGINE_NAME_RE.test(entry.name) || ENGINE_EXCLUDE_RE.test(entry.name)) continue
      const key = fullPath.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      try {
        const statResult = await stat(fullPath)
        found.push({
          filePath: fullPath,
          fileName: entry.name,
          sizeBytes: statResult.size,
          mtimeMs: statResult.mtimeMs,
          majorVersion: engineMajorVersion(entry.name),
        })
      } catch {
        // An unreadable candidate is skipped; the next readable one wins.
      }
    }
  }

  await walk(resolve(root), 0)
  return found.sort((a, b) => {
    const versionDelta = (b.majorVersion ?? 0) - (a.majorVersion ?? 0)
    return versionDelta !== 0 ? versionDelta : b.mtimeMs - a.mtimeMs
  })
}

/**
 * Pick one discovered engine. An exact path, exact file name, or unique name
 * fragment matches; otherwise the newest candidate wins.
 */
export function pickEngine(candidates: readonly EngineCandidate[], preferred?: string): EngineCandidate | undefined {
  const wanted = preferred?.trim()
  if (!wanted) return candidates[0]
  const lower = wanted.toLowerCase().replace(/\\/g, '/')
  const exactPath = candidates.find(item => item.filePath.toLowerCase().replace(/\\/g, '/') === lower)
  if (exactPath) return exactPath
  const exactName = candidates.find(item => item.fileName.toLowerCase() === lower)
  if (exactName) return exactName
  const partial = candidates.filter(item => item.fileName.toLowerCase().includes(lower))
  return partial.length === 1 ? partial[0] : undefined
}

export type CliSpawnFn = (...args: Parameters<typeof spawn>) => ChildProcess

/**
 * One live CliDebug child process.
 *
 * The constructor is internal; call {@link start} so handshake and registration
 * ordering stay explicit.
 */
export class CliDebugSession {
  private readonly child: ChildProcess
  private readonly stdoutRing: OutputRing = { chunks: [], discarded: 0 }
  private readonly stderrRing: OutputRing = { chunks: [], discarded: 0 }
  private readonly events: CliDebugEvent[] = []
  private readonly outTexts: string[] = []
  private readonly requestWaiters = new Map<
    string,
    { resolve: (event: CliDebugEvent) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
  >()
  private readonly eventWaiters: Array<{
    predicate: (event: CliDebugEvent) => boolean
    resolve: (event: CliDebugEvent | undefined) => void
    timer: NodeJS.Timeout
  }> = []
  private stdoutBuffer = ''
  private stderrBuffer = ''
  private stdoutPending = ''
  private stderrPending = ''
  private nextId = 1
  private nextEventSeq = 0
  private hello: CliDebugHello | undefined
  private exited = false
  private exitCode: number | null | undefined
  private spawnError: string | undefined
  private disposed = false
  private killed = false
  private readonly exitResolvers: Array<() => void> = []
  private readonly exitPromise: Promise<void>

  private constructor(child: ChildProcess) {
    this.child = child
    this.exitPromise = new Promise(resolve => this.exitResolvers.push(resolve))
    this.child.stdout?.setEncoding?.('utf8')
    this.child.stderr?.setEncoding?.('utf8')
    child.stdout?.on('data', (chunk: string) => {
      this.stdoutBuffer += chunk
      this.drainStreams()
    })
    child.stderr?.on('data', (chunk: string) => {
      this.stderrBuffer += chunk
      this.drainStreams()
    })
    child.stdin?.on('error', () => {})
    child.on('error', (error: Error) => {
      this.spawnError = error.message
      this.setExited(null)
    })
    child.on('exit', code => this.setExited(code))
    this.drainStreams()
  }

  /** Spawn the child without awaiting the handshake. */
  static spawn(
    exePath: string,
    args: readonly string[],
    options: { spawnFn?: CliSpawnFn | undefined } = {},
  ): CliDebugSession {
    const spawnFn = options.spawnFn ?? spawn
    const spawnOptions: SpawnOptions = {
      cwd: dirname(exePath),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: false,
    }
    const child = spawnFn(exePath, ['--CliDebug', ...args], spawnOptions)
    return new CliDebugSession(child)
  }

  /** Wait for the initial `hello` event after {@link spawn}. */
  async waitHello(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (this.hello === undefined && !this.exited && Date.now() < deadline) {
      await sleep(50)
    }
    if (this.spawnError) {
      throw new EraEngineError(`引擎进程启动失败：${this.spawnError}`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
    }
    if (this.hello === undefined) {
      const reason = this.exited
        ? `进程在握手前退出（退出码 ${this.exitCode ?? '无'}）——引擎可能不支持 --CliDebug 或加载阶段崩溃`
        : `握手超时（${Math.round(timeoutMs / 1000)} 秒内未收到 hello 事件）`
      throw new EraEngineError(reason, ERA_ENGINE_ERROR_CODES.HANDSHAKE_TIMEOUT)
    }
  }

  /** Spawn the engine and wait for its `hello` handshake. */
  static async start(
    exePath: string,
    args: readonly string[],
    options: { spawnFn?: CliSpawnFn | undefined; handshakeTimeoutMs?: number } = {},
  ): Promise<CliDebugSession> {
    const handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS
    const session = CliDebugSession.spawn(exePath, args, { spawnFn: options.spawnFn })
    try {
      await session.waitHello(handshakeTimeoutMs)
    } catch (error) {
      session.dispose()
      throw error
    }

    const readyDeadline = Date.now() + READY_TIMEOUT_MS
    while (!session.exited && Date.now() < readyDeadline) {
      if (session.hasEvent(event => event.type === 'ready')) break
      await sleep(50)
    }
    if (session.exited) {
      session.dispose()
      throw new EraEngineError(
        `进程在准备阶段退出（退出码 ${session.getExitCode() ?? '无'}）`,
        ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
      )
    }
    return session
  }

  /** Child PID, when the OS assigned it. */
  get pid(): number | undefined {
    return this.child.pid
  }

  /** Handshake facts from the engine. */
  getHello(): CliDebugHello | undefined {
    return this.hello
  }

  /** Whether the child exited. */
  isExited(): boolean {
    return this.exited
  }

  /** Whether this session was force-killed rather than cleanly closed. */
  wasKilled(): boolean {
    return this.killed
  }

  /** Process exit code, when available. */
  getExitCode(): number | null | undefined {
    return this.exitCode
  }

  /** Spawn-stage error, when present. */
  getSpawnError(): string | undefined {
    return this.spawnError
  }

  /** Non-consuming job output sources. */
  get outputSources(): readonly EngineOutputSource[] {
    return [
      { channel: 'stdout', read: from => this.readOutput(this.stdoutRing, this.stdoutPending, from) },
      { channel: 'stderr', read: from => this.readOutput(this.stderrRing, this.stderrPending, from) },
    ]
  }

  /** Whether an event matching the predicate has already arrived. */
  hasEvent(predicate: (event: CliDebugEvent) => boolean): boolean {
    return this.events.some(predicate)
  }

  /** Recent retained events, newest last. */
  snapshotEvents(limit = 20): readonly CliDebugEvent[] {
    return this.events.slice(-limit)
  }

  /** Sequence number of the newest retained protocol event (0 before the first). */
  eventSeq(): number {
    return this.nextEventSeq
  }

  /** Retained events strictly newer than `afterSeq`, oldest first. */
  eventsAfter(afterSeq: number, limit = 20): readonly CliDebugEvent[] {
    const matched = this.events.filter(event => eventSeqOf(event) > afterSeq)
    return limit > 0 ? matched.slice(-limit) : matched
  }

  /** Recent console output text, kept under the requested byte cap. */
  recentOutput(maxBytes: number): string {
    const cap = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 262_144
    return joinTail(this.outTexts, cap)
  }

  /** Recent stderr lines, kept under the requested byte cap. */
  recentStderr(maxBytes: number): string {
    const cap = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 4_096
    return joinTail(this.stderrRing.chunks.map(chunk => chunk.text), cap)
  }

  /**
   * Send one command; returns the assigned protocol id.
   *
   * A closed stdin or exited child is an explicit `SESSION_ENDED` error: the
   * caller must not believe a command was delivered when it was not.
   */
  send(cmd: Record<string, unknown>): string {
    const stdin = this.child.stdin
    if (this.disposed || this.exited || !stdin || stdin.destroyed || stdin.writableEnded === true) {
      throw new EraEngineError('引擎会话没有可用的输入通道（stdin 已关闭或进程已退出）', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
    }
    const id = String(this.nextId++)
    try {
      stdin.write(`${JSON.stringify({ ...cmd, id })}\n`, 'utf8')
    } catch (error) {
      throw new EraEngineError(
        `写入引擎 stdin 失败：${error instanceof Error ? error.message : String(error)}`,
        ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
        { cause: error },
      )
    }
    return id
  }

  /** Send a command and wait for its matched `result`. */
  async request(cmd: Record<string, unknown>, timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS): Promise<CliDebugEvent> {
    if (this.exited) throw new EraEngineError('引擎会话已退出', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
    const id = this.send(cmd)
    return new Promise<CliDebugEvent>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requestWaiters.delete(id)
        reject(new EraEngineError(`命令 ${String(cmd.cmd)} 超时（${timeoutMs}ms）`, ERA_ENGINE_ERROR_CODES.COMMAND_TIMEOUT))
      }, timeoutMs)
      this.requestWaiters.set(id, { resolve, reject, timer })
    })
  }

  /** Wait for the first matching buffered or future event. */
  async waitForEvent(predicate: (event: CliDebugEvent) => boolean, timeoutMs: number): Promise<CliDebugEvent | undefined> {
    const buffered = this.events.find(predicate)
    if (buffered) return buffered
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        const index = this.eventWaiters.findIndex(waiter => waiter.timer === timer)
        if (index >= 0) this.eventWaiters.splice(index, 1)
        resolve(undefined)
      }, timeoutMs)
      this.eventWaiters.push({ predicate, resolve, timer })
    })
  }

  /**
   * Wait for the first matching event strictly newer than `afterSeq`.
   *
   * The retained event ring keeps history, so waiting for "the next wait/dialog"
   * must pass the epoch captured before the action; otherwise an old event can
   * satisfy the wait and hide the real state.
   */
  async waitForEventAfter(
    predicate: (event: CliDebugEvent) => boolean,
    afterSeq: number,
    timeoutMs: number,
  ): Promise<CliDebugEvent | undefined> {
    const buffered = this.events.find(event => eventSeqOf(event) > afterSeq && predicate(event))
    if (buffered) return buffered
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        const index = this.eventWaiters.findIndex(waiter => waiter.timer === timer)
        if (index >= 0) this.eventWaiters.splice(index, 1)
        resolve(undefined)
      }, timeoutMs)
      this.eventWaiters.push({
        predicate: event => eventSeqOf(event) > afterSeq && predicate(event),
        resolve,
        timer,
      })
    })
  }

  /** Resolve when the child exits. */
  waitForExit(): Promise<void> {
    return this.exitPromise
  }

  /** Send `quit`, wait for a clean close, then force-kill if the grace expires. */
  async quit(graceMs = QUIT_GRACE_MS): Promise<void> {
    if (this.exited) return
    try {
      this.send({ cmd: 'quit' })
    } catch {
      this.kill()
      await this.waitForExit().catch(() => {})
      return
    }
    let graceTimer: NodeJS.Timeout | undefined
    const exited = await Promise.race([
      this.waitForExit().then(() => true),
      new Promise<boolean>(resolve => {
        graceTimer = setTimeout(() => resolve(false), graceMs)
      }),
    ])
    if (graceTimer !== undefined) clearTimeout(graceTimer)
    if (!exited) {
      this.kill()
      await this.waitForExit().catch(() => {})
    }
  }

  /** Force-terminate the child. Unsaved progress can be lost. */
  kill(): void {
    if (this.exited || this.disposed) return
    this.killed = true
    try {
      this.child.stdin?.end?.()
    } catch {
      // stdin may already be closing; the process kill below is the real fallback.
    }
    try {
      this.child.kill()
    } catch {
      // The OS may already have reaped the process; exit listeners settle it.
    }
  }

  /** Detach listeners, reject pending waiters, and kill a live child. */
  dispose(): void {
    if (this.disposed) return
    // Kill before flipping `disposed`: `kill()` is a no-op once disposed is set.
    this.kill()
    this.disposed = true
    for (const waiter of this.requestWaiters.values()) {
      clearTimeout(waiter.timer)
      waiter.reject(new EraEngineError('会话已关闭', ERA_ENGINE_ERROR_CODES.SESSION_ENDED))
    }
    this.requestWaiters.clear()
    for (const waiter of this.eventWaiters) {
      clearTimeout(waiter.timer)
      waiter.resolve(undefined)
    }
    this.eventWaiters.length = 0
    for (const resolver of this.exitResolvers) resolver()
    this.exitResolvers.length = 0
    this.child.removeAllListeners()
    this.child.stdout?.removeAllListeners()
    this.child.stderr?.removeAllListeners()
    // A late spawn/kill error must not become an unhandled 'error' event.
    this.child.on('error', () => {})
  }

  private drainStreams(): void {
    this.stdoutBuffer = this.drainBuffer(this.stdoutPending + this.stdoutBuffer, 'stdoutPending', line => this.handleLine(line))
    this.stderrBuffer = this.drainBuffer(this.stderrPending + this.stderrBuffer, 'stderrPending', line => this.appendChunk(this.stderrRing, `[stderr] ${line}`))
    this.truncatePartialLine('stdoutPending', this.stdoutRing)
    this.truncatePartialLine('stderrPending', this.stderrRing)
  }

  /** Keep an unterminated line bounded: drop the head and keep its tail plus a note. */
  private truncatePartialLine(key: 'stdoutPending' | 'stderrPending', ring: OutputRing): void {
    const pending = this[key]
    if (pending.length <= MAX_PARTIAL_LINE_CHARS) return
    this[key] = pending.slice(-PARTIAL_LINE_KEEP_CHARS)
    this.appendChunk(ring, `…[未换行输出超过 ${MAX_PARTIAL_LINE_CHARS} 字符，已截断并保留末尾 ${PARTIAL_LINE_KEEP_CHARS} 字符]`)
  }

  private drainBuffer(
    buffer: string,
    pendingKey: 'stdoutPending' | 'stderrPending',
    handle: (line: string) => void,
  ): string {
    let newlineIndex = buffer.indexOf('\n')
    while (newlineIndex >= 0) {
      const line = buffer.slice(0, newlineIndex).replace(/\r$/, '')
      buffer = buffer.slice(newlineIndex + 1)
      handle(line)
      newlineIndex = buffer.indexOf('\n')
    }
    this[pendingKey] = buffer.replace(/\r$/, '')
    return ''
  }

  private appendChunk(ring: OutputRing, text: string): void {
    const bytes = encoder.encode(text).byteLength
    ring.chunks.push({ text, bytes, at: ring.discarded + ring.chunks.reduce((total, chunk) => total + chunk.bytes, 0) })
    let retained = ring.chunks.reduce((total, chunk) => total + chunk.bytes, 0)
    while (ring.chunks.length > 1 && retained > MAX_OUTPUT_BYTES_PER_CHANNEL) {
      const removed = ring.chunks.shift()
      if (removed === undefined) break
      ring.discarded += removed.bytes
      retained -= removed.bytes
    }
  }

  private readOutput(ring: OutputRing, pending: string, fromByte: number): EngineSourceRead {
    const { chunks, discarded } = ring
    const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0)
    const pendingBytes = encoder.encode(pending).byteLength
    const retainedStart = discarded
    const retainedEnd = retainedStart + total + pendingBytes
    const safeFrom = Number.isSafeInteger(fromByte) && fromByte >= 0 ? fromByte : 0
    if (safeFrom >= retainedEnd) {
      return { text: '', nextOffset: retainedEnd, lossy: safeFrom > retainedEnd }
    }

    let cursor = retainedStart
    const matched: string[] = []
    let lossy = safeFrom < retainedStart
    for (const chunk of chunks) {
      const chunkStart = cursor
      const chunkEnd = cursor + chunk.bytes
      if (chunkEnd <= safeFrom) {
        cursor = chunkEnd
        continue
      }
      if (safeFrom > chunkStart) {
        const skipped = encoder.encode(chunk.text).subarray(safeFrom - chunkStart)
        matched.push(decoder.decode(skipped))
        lossy = true
      } else {
        matched.push(chunk.text)
      }
      cursor = chunkEnd
    }
    const pendingStart = retainedStart + total
    if (pending.trim() !== '') {
      if (safeFrom <= pendingStart) {
        matched.push(pending)
      } else {
        // The offset already covers the head of this unterminated line; only the new tail is delta.
        matched.push(decoder.decode(encoder.encode(pending).subarray(safeFrom - pendingStart)))
        lossy = true
      }
    }
    return { text: matched.join('\n'), nextOffset: retainedEnd, lossy }
  }

  private handleLine(line: string): void {
    if (!line.trim()) return
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      this.appendChunk(this.stdoutRing, line)
      return
    }
    if (typeof parsed !== 'object' || parsed === null) return
    const event = parsed as CliDebugEvent

    if (event.type === 'hello') {
      this.hello = event as CliDebugHello
    } else if (event.type === 'result') {
      const rawId = event.id
      const id = rawId === undefined ? undefined : String(rawId)
      const waiter = id === undefined ? undefined : this.requestWaiters.get(id)
      if (waiter) {
        clearTimeout(waiter.timer)
        if (id !== undefined) this.requestWaiters.delete(id)
        if (event.ok === false) {
          waiter.reject(new EraEngineError(String(event.error ?? '命令失败'), ERA_ENGINE_ERROR_CODES.COMMAND_FAILED))
        } else {
          waiter.resolve(event)
        }
        return
      }
    } else if (event.type === 'out' && typeof event.text === 'string') {
      this.outTexts.push(event.text)
      if (this.outTexts.length > MAX_RETAINED_EVENTS) this.outTexts.shift()
      this.appendChunk(this.stdoutRing, event.text)
    }

    event.seq = ++this.nextEventSeq
    event.at = Date.now()
    this.events.push(event)
    if (this.events.length > MAX_RETAINED_EVENTS) this.events.shift()
    for (let index = this.eventWaiters.length - 1; index >= 0; index--) {
      const waiter = this.eventWaiters[index]
      if (waiter && waiter.predicate(event)) {
        clearTimeout(waiter.timer)
        this.eventWaiters.splice(index, 1)
        waiter.resolve(event)
      }
    }
  }

  private setExited(code: number | null): void {
    if (this.exited) return
    this.exited = true
    this.exitCode = code
    this.flushTail()
    for (const waiter of this.eventWaiters) {
      clearTimeout(waiter.timer)
      waiter.resolve(undefined)
    }
    this.eventWaiters.length = 0
    for (const waiter of this.requestWaiters.values()) {
      clearTimeout(waiter.timer)
      waiter.reject(new EraEngineError('引擎已退出', ERA_ENGINE_ERROR_CODES.SESSION_ENDED))
    }
    this.requestWaiters.clear()
    for (const resolver of this.exitResolvers) resolver()
    this.exitResolvers.length = 0
  }

  private flushTail(): void {
    const stdoutTail = this.stdoutPending
    const stderrTail = this.stderrPending
    this.stdoutPending = ''
    this.stderrPending = ''
    this.stdoutBuffer = ''
    this.stderrBuffer = ''
    if (stdoutTail.trim()) this.handleLine(stdoutTail)
    if (stderrTail.trim()) this.appendChunk(this.stderrRing, stderrTail)
  }
}
