/**
 * The engine-called root set: functions the Emuera engine (or its fixed
 * dispatch chains) invoke without any static `CALL` in the scripts.
 *
 * Ported from emuera-tty's `called_by_system` root set (知识库/22 §22.3 A3).
 * Without it, a "never called" analysis reports these as dead code even though
 * removing them breaks the game:
 *
 * - **Event functions** — everything whose name starts with `EVENT`
 *   (EVENTFIRST, EVENTTURNEND, EVENTCOM_END, …). The engine calls them at
 *   fixed lifecycle points, and defining the same event function several times
 *   is legal (the engine runs every definition in order).
 * - **Engine-dispatched UI flows** — SHOW_STATUS / SHOW_USERCOM / USERCOM /
 *   SOURCE_CHECK / SHOW_JUEL / SHOW_ABLUP_SELECT / USERABLUP / SHOW_SHOP /
 *   USERSHOP / SAVEINFO / TITLE_LOADGAME / SYSTEM_AUTOSAVE / SYSTEM_TITLE /
 *   SYSTEM_LOADEND / CALLTRAINEND. The engine invokes them from its status,
 *   command-list, shop, save and title flows.
 * - **Numbered dispatch families** — `COM<n>` / `COM_ABLE<n>` / `ABLUP<n>`.
 *   Call trains and the command list reach them through `CALLFORM` with a
 *   runtime-built name, so no static reference can exist.
 *
 * `#FUNCTION` / `#FUNCTIONS` definitions are excluded from "never called"
 * separately (expression calls are resolved elsewhere), and any file that
 * contains a `CALLFORM`-family statement short-circuits the whole per-file
 * never-called report — both matching emuera-tty's conservative reading.
 *
 * @module dsh-era-harness/domain/symbols/system-calls
 */

/** Engine-dispatched function names, uppercase, exact match. */
export const SYSTEM_CALLED_EXACT_NAMES: ReadonlySet<string> = new Set([
  'SHOW_STATUS',
  'SHOW_USERCOM',
  'USERCOM',
  'SOURCE_CHECK',
  'CALLTRAINEND',
  'SHOW_JUEL',
  'SHOW_ABLUP_SELECT',
  'USERABLUP',
  'SHOW_SHOP',
  'USERSHOP',
  'SAVEINFO',
  'TITLE_LOADGAME',
  'SYSTEM_AUTOSAVE',
  'SYSTEM_TITLE',
  'SYSTEM_LOADEND',
])

/** Numbered dispatch families reached through runtime-built `CALLFORM` names. */
const NUMBERED_FAMILY_RE = /^(?:COM|COM_ABLE|ABLUP)\d+$/

/**
 * Whether a function name belongs to the engine-called root set.
 *
 * @param name - function name in any spelling; case is folded.
 * @returns true when the engine or a fixed dispatch chain calls it without a
 *   static `CALL`, so it must never be reported as dead code.
 */
export function isSystemCalledName(name: string): boolean {
  const key = name.trim().toUpperCase()
  if (key.startsWith('EVENT')) return true
  if (SYSTEM_CALLED_EXACT_NAMES.has(key)) return true
  return NUMBERED_FAMILY_RE.test(key)
}
