/**
 * Project profile model.
 *
 * Ported from `era-harness-core/src/profile/types.ts`. A profile is the cheap,
 * read-only answer to "what kind of eraTW tree am I looking at": engine build,
 * variant constants, scale, layout, naming families, encoding spread.
 *
 * @module dsh-era-harness/domain/profile/types
 */

/** One `KEY:VALUE` line of `emuera.config`. */
export interface ConfigEntry {
  key: string
  value: string
}

/** Parsed `emuera.config`. */
export interface EmueraConfig {
  entries: ConfigEntry[]
  /** Key lookup table, keys upper-cased (the file is case-insensitive). */
  lookup: Record<string, string>
}

/** One `#DIM CONST` declaration. */
export interface DimConstant {
  name: string
  value?: string
}

/** One parsed DIM header file. */
export interface DimInfo {
  file: string
  constants: DimConstant[]
  /** Number of `#DIM`/`#DIMS` lines, constants or not. */
  dimCount: number
}

/** One `ID,名称` enumeration row. */
export interface AlsEntry {
  id: number | null
  name: string
}

/** One variable family, e.g. `CFLAG` with or without a CSV/ALS enumeration. */
export interface VariableFamily {
  name: string
  alsEnumCount: number
  csvEnumCount: number
  /** Sample enumeration names, CSV names preferred. */
  sampleNames: string[]
}

/** One top-level segment of `ERB/`. */
export interface DirectoryInfo {
  name: string
  fileCount: number
  erbCount: number
}

/** Encoding buckets used by the profile sampler. */
export type EncodingKind = 'utf8Bom' | 'utf8' | 'cp932' | 'unknown'

/** How the sampled ERB files were encoded. */
export interface EncodingSample {
  sampledFiles: number
  utf8Bom: number
  utf8: number
  cp932: number
  unknown: number
}

/** Result of walking `ERB/`. */
export interface ErbTreeScan {
  /** Every `.ERB` path. */
  files: string[]
  directories: DirectoryInfo[]
  /** Total bytes of every file under `ERB/`. */
  totalBytes: number
}

/** Everything one profile pass reports. */
export interface ProjectProfile {
  root: string
  profiledAt: string
  engine: {
    exeFiles: string[]
    configFound: boolean
    lazyLoadingEntries: string[]
  }
  config: EmueraConfig | null
  variant: {
    nowVersion: string | undefined
    eraVersion: string | undefined
    subVersion: string | undefined
  } | null
  scale: {
    erbFileCount: number
    csvFileCount: number
    totalBytes: number
  }
  directories: DirectoryInfo[]
  variableFamilies: VariableFamily[]
  characters: { charaCsvCount: number }
  koujo: { present: boolean; personalDirCount: number }
  modding: { moddingDirPresent: boolean }
  encoding: EncodingSample
  hints: string[]
}
