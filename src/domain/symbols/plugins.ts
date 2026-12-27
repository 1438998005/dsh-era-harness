/**
 * Plugin method discovery for `CALLSHARP` targets.
 *
 * Emuera.EM/EE loads C# plugin assemblies from `Plugins/*.dll` next to the
 * engine executable and dispatches `CALLSHARP NAME(...)` to a plugin method by
 * name (case-insensitive). The target eraTW tree ships such plugins since the
 * V19 engine (`plugins/ChatCallSharp.dll`, `HttpSharp.dll`, `AiKeyProtect.dll`,
 * `ClassLibrary1.dll`), so treating `CALLSHARP` like an ordinary ERB `CALL`
 * reports every plugin call as a dead reference.
 *
 * Nothing here loads or executes a DLL. The raw bytes are read (bounded in size
 * and count) and candidate method names are collected from the ASCII metadata
 * strings of the CLI image:
 *
 * - a `FooMethod` type name contributes the stem `FOO` — the bundled plugins
 *   register `ChatMethod` as `CHAT`, `JsonEncodeMethod` as `JSONENCODE`;
 * - any prefix of a metadata token contributes `PREFIX + STEM`, so a plugin
 *   that registers `AiKey` + `Seal` as `AIKEYSEAL` resolves as well.
 *
 * The match is a heuristic by design: a `CALLSHARP` target that matches nothing
 * stays in the unresolved report (the safe direction), and an assembly without
 * the `PluginManifest` metadata token is ignored because the engine skips it.
 *
 * @module dsh-era-harness/domain/symbols/plugins
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Result of one plugin directory scan. */
export interface PluginScan {
  /** Directory name under the root (`Plugins` / `plugins`), or empty when absent. */
  dir: string
  /** DLLs carrying the `PluginManifest` metadata token. */
  dllCount: number
  /** Candidate method names (ASCII uppercase) that `CALLSHARP` may target. */
  methods: Set<string>
}

/** Largest DLL read into memory; bigger assemblies are skipped. */
const MAX_DLL_BYTES = 64 * 1024 * 1024
/** Cap on DLLs read per project. */
const MAX_DLLS = 64
/** Cap on generated candidate names across all DLLs. */
const MAX_CANDIDATES = 200_000
/** Token in the CLI metadata strings of every loadable plugin assembly. */
const MANIFEST_MARKER = 'PluginManifest'
/** `FooMethod` type names; `IPluginMethod`-style interfaces are filtered out below. */
const METHOD_TOKEN = /[A-Za-z_][A-Za-z0-9_]{1,80}Method(?![A-Za-z0-9_])/g
/** Metadata string tokens used as name prefixes (`AiKey` in `AiKeyProtect`). */
const TOKEN = /[A-Za-z_][A-Za-z0-9_]{2,40}/g

/**
 * Collect candidate method names from one assembly's metadata strings.
 * @param text - the DLL bytes decoded as latin1 (one char per byte).
 * @param methods - project-wide candidate set, mutated in place.
 */
function collectCandidates(text: string, methods: Set<string>): void {
  const stems = new Set<string>()
  for (const match of text.matchAll(METHOD_TOKEN)) {
    const token = match[0]
    // Interfaces such as IPluginMethod are not plugin methods.
    if (/^I[A-Z]/.test(token)) continue
    const stem = token.slice(0, -'Method'.length).toUpperCase()
    if (stem.length >= 2) stems.add(stem)
  }
  if (stems.size === 0) return

  const prefixes = new Set<string>([''])
  for (const match of text.matchAll(TOKEN)) {
    const token = match[0].toUpperCase()
    const limit = Math.min(token.length, 16)
    for (let length = 2; length <= limit; length += 1) prefixes.add(token.slice(0, length))
  }
  for (const prefix of prefixes) {
    for (const stem of stems) {
      if (methods.size >= MAX_CANDIDATES) return
      methods.add(prefix + stem)
    }
  }
}

/**
 * Scan `<root>/Plugins` (or `plugins`) for plugin DLLs and their method names.
 *
 * Never throws: a missing or unreadable plugin directory yields an empty scan,
 * because the symbol index must still build for projects without plugins.
 *
 * @param root - absolute project root.
 * @returns directory name, plugin DLL count and candidate method names.
 */
export async function scanPlugins(root: string): Promise<PluginScan> {
  const empty: PluginScan = { dir: '', dllCount: 0, methods: new Set() }
  let dirName = ''
  try {
    const entries = await readdir(root, { withFileTypes: true })
    const match = entries.find(entry => entry.isDirectory() && entry.name.toLowerCase() === 'plugins')
    if (match === undefined) return empty
    dirName = match.name
  } catch {
    return empty
  }

  const dirPath = join(root, dirName)
  const methods = new Set<string>()
  let dllCount = 0
  try {
    const names = (await readdir(dirPath))
      .filter(name => name.toLowerCase().endsWith('.dll'))
      .sort()
    for (const name of names.slice(0, MAX_DLLS)) {
      const path = join(dirPath, name)
      try {
        const info = await stat(path)
        if (!info.isFile() || info.size > MAX_DLL_BYTES) continue
        const text = await readFile(path, 'latin1')
        // The engine only loads assemblies that expose a PluginManifest type.
        if (!text.includes(MANIFEST_MARKER)) continue
        dllCount += 1
        collectCandidates(text, methods)
      } catch {
        // A single unreadable DLL must not sink the scan.
      }
    }
  } catch {
    return { dir: dirName, dllCount, methods }
  }
  return { dir: dirName, dllCount, methods }
}