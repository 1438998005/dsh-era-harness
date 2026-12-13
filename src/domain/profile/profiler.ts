/**
 * Project profiling.
 *
 * Ported from `era-harness-core/src/profile/profiler.ts`. Every text read goes
 * through the encoding-safe channel: ERB, CSV and config files may be UTF-8 BOM
 * or CP932, and a raw `readFile('utf8')` would both mangle CP932 and leave the
 * BOM on the first field (which breaks the first CSV row).
 *
 * A missing file degrades to `null`/empty instead of failing — a profile is a
 * best-effort sketch, and half a project is still useful. Only a missing root is
 * an error.
 *
 * @module dsh-era-harness/domain/profile/profiler
 */

import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isInsideRoot } from '../path.ts'
import { EraFileError, readTextFile } from '../read-erb.ts'
import {
  configGetBoolean,
  configGetNumber,
  parseEmueraConfig,
} from './config.ts'
import { parseAlsEntries, parseCsvEntries } from './csv.ts'
import { parseDimFile } from './dim.ts'
import { countFilesByExt, sampleErbEncodings, scanErbTree } from './scan.ts'
import type { DimConstant, ProjectProfile, VariableFamily } from './types.ts'

/** Options for one profile pass. */
export interface ProfileOptions {
  /** How many ERB files to sample for encoding; default 30. */
  encodingSampleCount?: number
  /** Enumeration names kept per variable family; default 5. */
  maxSampleNames?: number
  /** Byte cap for one profile text read; default 4 MiB. */
  maxFileBytes?: number
  /** Caller cancellation. */
  signal?: AbortSignal
}

/** Byte cap for one profile text read; default 4 MiB. */
const DEFAULT_MAX_FILE_BYTES = 4194304

/** Root missing or not a directory. */
export const ERA_ROOT_NOT_FOUND = 'ERA_ROOT_NOT_FOUND'

/** eraTW's conventional directory names (era-wide Japanese layout). */
const KOJO_DIR = '口上・メッセージ関連'
const PERSONAL_DIR = '個人口上'
const MODDING_DIR = '魔改内容'
const DIM_FILES = ['DIM.ERH', 'DIM_als.ERH']

/** CSV names that are not variable families. */
const CSV_DENYLIST = new Set(['VARIABLESIZE'])

async function pathExists(p: string): Promise<boolean> {
  try {
    const info = await stat(p)
    return info.isDirectory()
  } catch {
    return false
  }
}

/**
 * Build the profile of one eraTW tree.
 * @param root - project root (the directory holding `ERB/`, `CSV/`, `emuera.exe`).
 * @param options - sampling and cancellation options.
 * @returns the profile.
 * @throws EraFileError with `ERA_ROOT_NOT_FOUND` when the root is not a directory.
 */
export async function profileProject(root: string, options: ProfileOptions = {}): Promise<ProjectProfile> {
  const rootAbs = resolve(root)
  if (!(await pathExists(rootAbs))) {
    throw new EraFileError(`Project root not found: ${rootAbs}`, ERA_ROOT_NOT_FOUND)
  }
  const encodingSampleCount = options.encodingSampleCount ?? 30
  const maxSampleNames = options.maxSampleNames ?? 5
  const readOptions = {
    maxBytes: options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES,
    ...(options.signal ? { signal: options.signal } : {}),
  }

  async function readTextIfExists(p: string): Promise<string | null> {
    // The profile reads known child files directly. A symlinked config/DIM/CSV
    // must not become a way to read outside the project just because the root
    // itself was accepted.
    if (!isInsideRoot(rootAbs, p)) return null
    try {
      return (await readTextFile(p, readOptions)).text
    } catch (error) {
      // A profile is best-effort, but it must not swallow a cancelled request.
      if (options.signal?.aborted) throw error
      return null
    }
  }

  // ---- engine executables ----
  const rootEntries = await readdir(rootAbs, { withFileTypes: true })
  const exeFiles = rootEntries
    .filter(entry => !entry.isSymbolicLink() && entry.isFile() && /^emuera.*\.exe$/i.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .reverse()

  // ---- emuera.config / lazyloading.cfg ----
  const configText = await readTextIfExists(join(rootAbs, 'emuera.config'))
  const config = configText === null ? null : parseEmueraConfig(configText)
  const lazyCfgText = await readTextIfExists(join(rootAbs, 'lazyloading.cfg'))
  const lazyLoadingEntries = lazyCfgText
    ? lazyCfgText
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line !== '' && !line.startsWith(';'))
    : []

  // ---- DIM.ERH / DIM_als.ERH ----
  const erbRoot = join(rootAbs, 'ERB')
  const constants: DimConstant[] = []
  for (const name of DIM_FILES) {
    const text = await readTextIfExists(join(erbRoot, name))
    if (text === null) continue
    for (const constant of parseDimFile(text, name).constants) {
      if (!constants.some(existing => existing.name === constant.name)) constants.push(constant)
    }
  }
  const findConst = (name: string): string | undefined =>
    constants.find(constant => constant.name.toUpperCase() === name.toUpperCase())?.value
  /** Strip the FORM `@` prefix and the surrounding quotes so versions read naturally. */
  const stripValue = (value: string | undefined): string | undefined =>
    value === undefined ? undefined : value.replace(/^@/, '').replace(/^"(.*)"$/, '$1')
  const variant = constants.length > 0
    ? (() => {
        const nowVersion = stripValue(findConst('NOW_VERSION'))
        const subRaw = stripValue(findConst('eraTW_SubVersion'))
        // eratw writes the sub-version as `画蛇添足CH{NOW_VERSION}`
        const subVersion = subRaw?.replace(/\{NOW_VERSION\}/g, nowVersion ?? '')
        return { nowVersion, eraVersion: stripValue(findConst('eraTW_Version')), subVersion }
      })()
    : null

  // ---- ERB tree + encoding sample ----
  const tree = isInsideRoot(rootAbs, erbRoot)
    ? await scanErbTree(erbRoot)
    : { files: [] as string[], directories: [], totalBytes: 0 }
  const encoding = await sampleErbEncodings(tree.files, encodingSampleCount)

  // ---- CSV variable families ----
  const csvRoot = join(rootAbs, 'CSV')
  const csvSafe = isInsideRoot(rootAbs, csvRoot)
  const csvDirEntries = csvSafe ? await readdir(csvRoot, { withFileTypes: true }).catch(() => []) : []
  const alsByName = new Map<string, string>()
  const csvByName = new Map<string, string>()
  for (const entry of csvDirEntries) {
    if (entry.isSymbolicLink() || !entry.isFile()) continue
    const m = /^(.+)\.(als|csv)$/i.exec(entry.name)
    if (!m) continue
    const base = (m[1] ?? '').toUpperCase()
    if (base.startsWith('_') || CSV_DENYLIST.has(base)) continue
    const target = (m[2] ?? '').toUpperCase() === 'ALS' ? alsByName : csvByName
    if (!target.has(base)) target.set(base, entry.name)
  }
  const families: VariableFamily[] = []
  for (const base of new Set([...alsByName.keys(), ...csvByName.keys()])) {
    const alsName = alsByName.get(base)
    const csvName = csvByName.get(base)
    const alsText = alsName === undefined ? null : await readTextIfExists(join(csvRoot, alsName))
    const csvText = csvName === undefined ? null : await readTextIfExists(join(csvRoot, csvName))
    const alsEntries = alsText === null ? [] : parseAlsEntries(alsText)
    const csvEntries = csvText === null ? [] : parseCsvEntries(csvText)
    const sampleNames = (csvEntries.length > 0 ? csvEntries : alsEntries)
      .slice(0, maxSampleNames)
      .map(entry => entry.name)
    families.push({ name: base, alsEnumCount: alsEntries.length, csvEnumCount: csvEntries.length, sampleNames })
  }
  families.sort((a, b) => (b.csvEnumCount + b.alsEnumCount) - (a.csvEnumCount + a.alsEnumCount))

  // ---- characters, 口上, 魔改 ----
  const charaRoot = join(csvRoot, 'Chara')
  const charaCsvCount = isInsideRoot(rootAbs, charaRoot)
    ? await countFilesByExt(charaRoot, ['.CSV'])
    : 0
  const csvFileCount = csvSafe ? await countFilesByExt(csvRoot, ['.CSV']) : 0
  const koujoRoot = join(erbRoot, KOJO_DIR)
  const koujoPresent = isInsideRoot(rootAbs, koujoRoot) && await pathExists(koujoRoot)
  let personalDirCount = 0
  if (koujoPresent) {
    const personalRoot = join(koujoRoot, PERSONAL_DIR)
    if (isInsideRoot(rootAbs, personalRoot)) {
      const personalEntries = await readdir(personalRoot, { withFileTypes: true }).catch(() => [])
      personalDirCount = personalEntries.filter(entry => !entry.isSymbolicLink() && entry.isDirectory()).length
    }
  }
  const moddingRoot = join(erbRoot, MODDING_DIR)
  const moddingDirPresent = isInsideRoot(rootAbs, moddingRoot) && await pathExists(moddingRoot)

  // ---- derived hints ----
  const hints: string[] = []
  if (configGetBoolean(config, 'USELAZYLOADING') === true) {
    hints.push('懒加载已开启（USELAZYLOADING=YES）：未加载文件的诊断可能延迟，单次日志干净≠无问题')
  }
  if (configGetBoolean(config, 'ALLOW DEBUG COMMANDS') === true) {
    hints.push('调试指令已允许（ALLOW DEBUG COMMANDS=YES）')
  }
  if (configGetBoolean(config, 'USE ERD') === true) {
    hints.push('ERD 命名生效（USE ERD=YES）：标识符定义来自 ERD 文件')
  }
  if (configGetBoolean(config, 'USE _RENAME.CSV FILE') === true) {
    // `_Rename.csv` is a text macro, not an identifier rename: each row is
    // `值, 名字` and `[[名字]]` in ERB is replaced by that value before lexing.
    // It does not touch function or variable names, so a symbol index needs no
    // restoration step — it only has to ignore `[[…]]`.
    hints.push('_Rename.csv 生效：[[名字]] 在词法分析前被替换成 CSV 左列的文本（注释里也替换），它不是标识符重命名')
  }
  if (configGetBoolean(config, 'USE _REPLACE.CSV FILE') === true) {
    hints.push('_Replace.csv 生效：影响显示与加载提示，不改变标识符')
  }
  if (configGetNumber(config, 'MINIMUM WARNING LEVEL') === 0) {
    hints.push('最低警告等级 0：启动警告量大，勿为消警告改逻辑')
  }
  if (configGetBoolean(config, 'SEARCH SUBFOLDERS') === true) {
    hints.push('递归加载子目录（SEARCH SUBFOLDERS=YES）+ 按文件名排序，索引可依赖此顺序')
  }
  if (exeFiles.length > 1) {
    hints.push(`检测到 ${exeFiles.length} 个引擎 exe：实际行为以启动的那个为准，注意版本差异`)
  }
  if (koujoPresent) {
    hints.push(`口上系统存在（個人口上 ${personalDirCount} 个角色目录）`)
  }
  if (moddingDirPresent) {
    hints.push('魔改内容目录存在：自研代码集中地，改动归属需先判定本体/口上身份')
  }
  const dualFamilies = families.filter(family => family.alsEnumCount > 0 && family.csvEnumCount > 0)
  if (dualFamilies.length > 0) {
    hints.push(`${dualFamilies.length} 个变量家族同时存在 .als/.csv：简繁双语命名并存（如 CFLAG），修标识符必须查证`)
  }
  if (encoding.cp932 > 0) {
    hints.push(`编码采样发现 ${encoding.cp932} 个 CP932 文件：读写必须做编码探测与还原`)
  }

  return {
    root: rootAbs,
    profiledAt: new Date().toISOString(),
    engine: { exeFiles, configFound: config !== null, lazyLoadingEntries },
    config,
    variant,
    scale: { erbFileCount: tree.files.length, csvFileCount, totalBytes: tree.totalBytes },
    directories: tree.directories,
    variableFamilies: families,
    characters: { charaCsvCount },
    koujo: { present: koujoPresent, personalDirCount },
    modding: { moddingDirPresent },
    encoding,
    hints,
  }
}
