/**
 * Hide the Win32 top-level windows of one engine process.
 *
 * Emuera's CliDebug mode opens two visible windows: a debug console and the
 * game window. `Get-Process(...).MainWindowHandle` can stay `0` in this mode,
 * so this module enumerates every top-level window owned by the PID and calls
 * `ShowWindow(SW_HIDE)` on each visible one.
 *
 * The window object is not destroyed. Its message loop keeps running, which is
 * why `screen` / `buttons` / `click` / `input` keep working after hiding. This
 * is not a true headless mode: it still needs an interactive Windows desktop.
 *
 * @module dsh-era-harness/domain/engine/window
 */

import { spawn } from 'node:child_process'

/** Why window hiding did not reach the requested state. */
export type HideWindowReason =
  | 'non-windows'
  | 'process-exited'
  | 'no-visible-window'
  | 'timeout'
  | 'still-visible'
  | 'powershell-failed'

/** Result of one hide attempt. Never throws for an engine-side failure. */
export interface HideWindowResult {
  /** Whether the platform has a Win32 window API. */
  supported: boolean
  /** True only when at least one window was found and all are now invisible. */
  hidden: boolean
  /** Number of top-level windows that were hidden. */
  windows: number
  /** Handles that were hidden, in discovery order. */
  handles: number[]
  /** Failure reason, absent on success. */
  reason?: HideWindowReason | undefined
  /** Short diagnostic text for logs; may contain PowerShell stderr. */
  detail?: string | undefined
}

/** One PowerShell run, injectable for tests. */
export interface PowerShellRunResult {
  code: number | null
  stdout: string
  stderr: string
}

/** Runs one encoded PowerShell script. */
export type PowerShellRunner = (script: string, timeoutMs: number) => Promise<PowerShellRunResult>

const DEFAULT_TIMEOUT_MS = 15_000
const MAX_TIMEOUT_MS = 60_000
const MAX_CAPTURE_BYTES = 64_000
const POWERSHELL_CANDIDATES = ['powershell.exe', 'pwsh.exe'] as const

function clampTimeout(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(1_000, Math.floor(value)))
}

function captureTail(current: string, chunk: string): string {
  const merged = current + chunk
  return merged.length > MAX_CAPTURE_BYTES ? merged.slice(-MAX_CAPTURE_BYTES) : merged
}

/** Encode a script for `powershell.exe -EncodedCommand` (UTF-16LE + Base64). */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

/**
 * Build the hide script.
 *
 * The script polls until a visible top-level window appears, hides every visible
 * window owned by the PID, then keeps polling briefly to catch windows created
 * later (the game window can appear after the debug console).
 */
export function buildHideWindowScript(pid: number, timeoutMs = DEFAULT_TIMEOUT_MS): string {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('pid must be a positive integer')
  const timeout = clampTimeout(timeoutMs)
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$targetPid = ${pid}
$deadline = (Get-Date).AddMilliseconds(${timeout})
$hidden = @{}
$everVisible = $false
$lastHide = Get-Date

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class EraWindowHide {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@

while ((Get-Date) -lt $deadline) {
  $alive = $true
  try {
    $proc = [System.Diagnostics.Process]::GetProcessById($targetPid)
    if ($proc.HasExited) { $alive = $false }
  } catch {
    $alive = $false
  }
  if (-not $alive) {
    Write-Output 'PROCESS_EXITED'
    exit 2
  }

  $visible = New-Object System.Collections.ArrayList
  $callback = [EraWindowHide+EnumWindowsProc]{ param($hWnd, $lParam)
    $ownerPid = 0
    [EraWindowHide]::GetWindowThreadProcessId($hWnd, [ref]$ownerPid) | Out-Null
    if ($ownerPid -eq $targetPid -and [EraWindowHide]::IsWindowVisible($hWnd)) {
      [void]$visible.Add($hWnd.ToInt64())
    }
    return $true
  }
  [EraWindowHide]::EnumWindows($callback, [IntPtr]::Zero) | Out-Null

  if ($visible.Count -gt 0) {
    $everVisible = $true
    foreach ($handle in $visible) {
      [EraWindowHide]::ShowWindow([IntPtr]$handle, 0) | Out-Null
      $hidden[$handle] = $true
    }
    $lastHide = Get-Date
  } elseif ($everVisible -and ((Get-Date) - $lastHide).TotalMilliseconds -gt 400) {
    break
  }

  Start-Sleep -Milliseconds 150
}

if (-not $everVisible) {
  Write-Output 'NO_VISIBLE_WINDOW'
  exit 3
}

# Catch a window that appeared between the last enumeration and the final check.
Start-Sleep -Milliseconds 300
$late = New-Object System.Collections.ArrayList
$lateCallback = [EraWindowHide+EnumWindowsProc]{ param($hWnd, $lParam)
  $ownerPid = 0
  [EraWindowHide]::GetWindowThreadProcessId($hWnd, [ref]$ownerPid) | Out-Null
  if ($ownerPid -eq $targetPid -and [EraWindowHide]::IsWindowVisible($hWnd)) {
    [void]$late.Add($hWnd.ToInt64())
  }
  return $true
}
[EraWindowHide]::EnumWindows($lateCallback, [IntPtr]::Zero) | Out-Null
foreach ($handle in $late) {
  [EraWindowHide]::ShowWindow([IntPtr]$handle, 0) | Out-Null
  $hidden[$handle] = $true
}

$stillVisible = 0
foreach ($handle in $hidden.Keys) {
  if ([EraWindowHide]::IsWindowVisible([IntPtr]$handle)) { $stillVisible++ }
}

Write-Output ('COUNT:' + $hidden.Count)
foreach ($handle in $hidden.Keys) {
  Write-Output ('WINDOW:' + $handle + ':' + [EraWindowHide]::IsWindowVisible([IntPtr]$handle))
}
if ($stillVisible -gt 0) {
  Write-Output ('STILL_VISIBLE:' + $stillVisible)
  exit 4
}
exit 0
`
}

function runOnePowerShell(exe: string, encoded: string, timeoutMs: number): Promise<PowerShellRunResult & { spawnError?: string }> {
  return new Promise(resolve => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer: NodeJS.Timeout | undefined

    const finish = (code: number | null, spawnError?: string): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolve(spawnError === undefined ? { code, stdout, stderr } : { code, stdout, stderr, spawnError })
    }

    let child
    try {
      child = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      finish(null, String(error))
      return
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = captureTail(stdout, String(chunk))
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = captureTail(stderr, String(chunk))
    })
    child.on('error', (error: Error) => {
      finish(null, error.message)
    })
    child.on('close', code => {
      finish(code)
    })

    timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // The process may already be gone; the close handler settles the promise.
      }
      finish(null, 'timeout')
    }, timeoutMs + 30_000)
  })
}

async function defaultRunner(script: string, timeoutMs: number): Promise<PowerShellRunResult> {
  const encoded = encodePowerShell(script)
  let last: PowerShellRunResult = { code: null, stdout: '', stderr: 'PowerShell not found' }
  for (const exe of POWERSHELL_CANDIDATES) {
    const result = await runOnePowerShell(exe, encoded, timeoutMs)
    last = { code: result.code, stdout: result.stdout, stderr: result.stderr }
    if (result.spawnError === undefined) return last
    if (!/ENOENT|not found|cannot find/i.test(result.spawnError)) return last
  }
  return last
}

function detailOf(stderr: string): string | undefined {
  const text = stderr.replace(/\s+/g, ' ').trim()
  if (!text) return undefined
  return text.length > 600 ? `${text.slice(0, 600)}…` : text
}

/** Parse the script's line protocol into a result. Exported for tests. */
export function parseHideWindowOutput(result: PowerShellRunResult): HideWindowResult {
  const lines = result.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const handles: number[] = []
  let count = 0
  let stillVisible = 0

  for (const line of lines) {
    const countMatch = /^COUNT:(\d+)$/.exec(line)
    if (countMatch) {
      count = Number.parseInt(countMatch[1] ?? '0', 10)
      continue
    }
    const windowMatch = /^WINDOW:(\d+):(True|False)$/i.exec(line)
    if (windowMatch) {
      const handle = Number.parseInt(windowMatch[1] ?? '0', 10)
      if (handle > 0) handles.push(handle)
      if (windowMatch[2]?.toLowerCase() === 'true') stillVisible += 1
      continue
    }
    const stillMatch = /^STILL_VISIBLE:(\d+)$/.exec(line)
    if (stillMatch) stillVisible = Number.parseInt(stillMatch[1] ?? '0', 10)
  }

  const base = {
    supported: true,
    windows: handles.length > 0 ? handles.length : count,
    handles,
  }

  if (lines.includes('PROCESS_EXITED')) {
    return { ...base, hidden: false, reason: 'process-exited' }
  }
  if (lines.includes('NO_VISIBLE_WINDOW')) {
    return { ...base, hidden: false, reason: 'no-visible-window' }
  }
  if (stillVisible > 0 || result.code === 4) {
    return { ...base, hidden: false, reason: 'still-visible', detail: detailOf(result.stderr) }
  }
  if (result.code !== 0) {
    return { ...base, hidden: false, reason: 'powershell-failed', detail: detailOf(result.stderr) }
  }
  if (count === 0) {
    return { ...base, hidden: false, reason: 'no-visible-window' }
  }
  if (handles.length > 0 && stillVisible === 0) {
    return { ...base, hidden: true }
  }
  return { ...base, hidden: false, reason: 'powershell-failed', detail: detailOf(result.stderr) }
}

/** Hide every visible top-level window owned by `pid`. */
export async function hideMainWindow(
  pid: number,
  options: { timeoutMs?: number; runner?: PowerShellRunner; platform?: NodeJS.Platform } = {},
): Promise<HideWindowResult> {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32') {
    return { supported: false, hidden: false, windows: 0, handles: [], reason: 'non-windows' }
  }

  const timeoutMs = clampTimeout(options.timeoutMs)
  const script = buildHideWindowScript(pid, timeoutMs)
  const runner = options.runner ?? defaultRunner
  try {
    const result = await runner(script, timeoutMs)
    return parseHideWindowOutput(result)
  } catch (error) {
    return {
      supported: true,
      hidden: false,
      windows: 0,
      handles: [],
      reason: 'powershell-failed',
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}
