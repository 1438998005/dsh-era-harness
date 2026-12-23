/**
 * Host half of the bare-name root row `era-harness-client` (`name: dsh-era-harness`).
 *
 * The browser Client half is materialized from `exports["./client"]`
 * (`lib/client.js`) for this very row. The Host half MUST stay inert: on
 * non-Era sessions the row is the only thing mounted from this package, so any
 * tool, policy, skill or prompt registration here would leak into every mode.
 *
 * The era tools live behind the `dsh-era-harness/tools` entry (`src/index.ts`),
 * which is mounted only inside the three era presets.
 *
 * @module dsh-era-harness/host
 */

export const name = 'dsh-era-harness'

/** Nothing to mount on the Host side. */
export function apply(): void {}