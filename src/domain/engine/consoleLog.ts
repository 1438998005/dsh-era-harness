/**
 * Read the engine's complete console diagnostic dump.
 *
 * Emuera overwrites `debug/console.log` for each launch (the same lifecycle as
 * `Analysis.log`), so the post-run file contains the current session's console
 * diagnostics. The reader returns the whole dump; the compile runner keeps it
 * only when it reports more diagnostics than the capped `Analysis.log`.
 *
 * @module dsh-era-harness/domain/engine/consoleLog
 */

import { readFile } from 'node:fs/promises'
import { access } from 'node:fs/promises'

/** A console dump reader bound to one post-run log path. */
export interface ConsoleLogSource {
  read: (path: string) => Promise<string>
}

/** Return a reader when the console dump exists; otherwise return undefined. */
export async function inspectConsoleLog(path: string): Promise<ConsoleLogSource | undefined> {
  try {
    await access(path)
  } catch {
    return undefined
  }

  return { read: logPath => readFile(logPath, 'utf8') }
}
