/**
 * `era_profile`: one bounded read-only profile of an eraTW project tree.
 *
 * The profile answers the questions a model must settle before touching ERB:
 * which engine build, which variant/version, how big the tree is, where the code
 * lives, which naming families are enumerated, and how encodings are spread.
 * Everything is capped so the answer stays a page, not a dump.
 *
 * @module dsh-era-harness/tools/profile
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { isAbsolute } from 'node:path'
import type { Config } from '../config.ts'
import { effectiveGameRoot } from '../domain/identity.ts'
import { profileProject } from '../domain/profile/profiler.ts'
import type { ProfileOptions } from '../domain/profile/profiler.ts'
import type { ProjectProfile } from '../domain/profile/types.ts'
import type { DirectoryInfo, VariableFamily } from '../domain/profile/types.ts'

/** Directories listed by default. */
const DEFAULT_MAX_DIRECTORIES = 10
/** Variable families listed by default. */
const DEFAULT_MAX_FAMILIES = 12
/** Upper bound for directory rows; keeps the report a page, not a tree dump. */
const MAX_DIRECTORIES = 50
/** Upper bound for variable-family rows. */
const MAX_FAMILIES = 50
/** Upper bound for encoding samples; each sample opens one file. */
const MAX_ENCODING_SAMPLES = 500
/** Config entries listed by default. */
const MAX_CONFIG_ENTRIES = 40

/** The bounded profile returned to the model. */
export interface ProfileReport {
  root: string
  profiledAt: string
  engine: {
    exeFiles: string[]
    configFound: boolean
    lazyLoadingCount: number
  }
  variant: { nowVersion: string | null; eraVersion: string | null; subVersion: string | null } | null
  scale: { erbFileCount: number; csvFileCount: number; totalBytes: number }
  encoding: { sampledFiles: number; utf8Bom: number; utf8: number; cp932: number; unknown: number }
  directories: DirectoryInfo[]
  directoryCount: number
  variableFamilies: VariableFamily[]
  familyCount: number
  characters: { charaCsvCount: number }
  koujo: { present: boolean; personalDirCount: number }
  modding: { moddingDirPresent: boolean }
  config: { entryCount: number; entries: Array<{ key: string; value: string }> }
  hints: string[]
}

/**
 * Reduce a full profile to its report shape.
 * @param profile - full profile.
 * @param maxDirectories - how many directory rows to keep.
 * @param maxFamilies - how many family rows to keep.
 * @returns the bounded report.
 */
export function toProfileReport(
  profile: ProjectProfile,
  maxDirectories: number,
  maxFamilies: number,
): ProfileReport {
  return {
    root: profile.root,
    profiledAt: profile.profiledAt,
    engine: {
      exeFiles: profile.engine.exeFiles,
      configFound: profile.engine.configFound,
      lazyLoadingCount: profile.engine.lazyLoadingEntries.length,
    },
    variant: profile.variant === null
      ? null
      : {
          nowVersion: profile.variant.nowVersion ?? null,
          eraVersion: profile.variant.eraVersion ?? null,
          subVersion: profile.variant.subVersion ?? null,
        },
    scale: profile.scale,
    encoding: profile.encoding,
    directories: profile.directories.slice(0, maxDirectories),
    directoryCount: profile.directories.length,
    variableFamilies: profile.variableFamilies.slice(0, maxFamilies),
    familyCount: profile.variableFamilies.length,
    characters: profile.characters,
    koujo: profile.koujo,
    modding: profile.modding,
    config: {
      entryCount: profile.config?.entries.length ?? 0,
      entries: profile.config?.entries.slice(0, MAX_CONFIG_ENTRIES) ?? [],
    },
    hints: profile.hints,
  }
}

/**
 * Render a report as compact text.
 * @param report - bounded profile.
 * @returns the text the model reads.
 */
export function formatProfile(report: ProfileReport): string {
  const lines: string[] = []
  const mb = (report.scale.totalBytes / (1024 * 1024)).toFixed(1)
  lines.push(`${report.root} — profile @ ${report.profiledAt}`)

  const variant = report.variant === null
    ? 'variant unknown'
    : [
        report.variant.eraVersion === null ? null : `eraTW ${report.variant.eraVersion}`,
        report.variant.subVersion === null ? null : `sub ${report.variant.subVersion}`,
        report.variant.nowVersion === null ? null : `NOW_VERSION ${report.variant.nowVersion}`,
      ].filter((part): part is string => part !== null).join(', ') || 'variant present'
  lines.push(`engine: ${report.engine.exeFiles.join(', ') || '(none)'} · config ${report.engine.configFound ? 'found' : 'missing'} · lazyloading ${report.engine.lazyLoadingCount} entries · ${variant}`)

  lines.push(`scale: ${report.scale.erbFileCount} ERB, ${report.scale.csvFileCount} CSV, ${mb} MB under ERB/`)
  lines.push(
    `encoding sample: ${report.encoding.sampledFiles} files → utf8-bom ${report.encoding.utf8Bom}, utf8 ${report.encoding.utf8}, cp932 ${report.encoding.cp932}, unknown ${report.encoding.unknown}`,
  )

  lines.push('', `directories (${report.directoryCount} total):`)
  for (const dir of report.directories) {
    lines.push(`  ${dir.name} — ${dir.fileCount} files / ${dir.erbCount} ERB`)
  }

  lines.push('', `variable families (${report.familyCount} total):`)
  for (const family of report.variableFamilies) {
    const sample = family.sampleNames.length > 0 ? ` e.g. ${family.sampleNames.join(', ')}` : ''
    lines.push(`  ${family.name} — als ${family.alsEnumCount}, csv ${family.csvEnumCount}${sample}`)
  }

  lines.push(
    '',
    `characters: ${report.characters.charaCsvCount} Chara CSV · koujo ${report.koujo.present ? `present (${report.koujo.personalDirCount} personal dirs)` : 'absent'} · 魔改内容 ${report.modding.moddingDirPresent ? 'present' : 'absent'}`,
  )

  if (report.config.entries.length > 0) {
    lines.push('', `emuera.config (${report.config.entryCount} entries):`)
    for (const entry of report.config.entries) lines.push(`  ${entry.key}: ${entry.value}`)
    if (report.config.entryCount > report.config.entries.length) {
      lines.push(`  … ${report.config.entryCount - report.config.entries.length} more entries not shown`)
    }
  }

  if (report.hints.length > 0) {
    lines.push('', 'hints:')
    for (const hint of report.hints) lines.push(`- ${hint}`)
  }

  return lines.join('\n')
}

/**
 * Register the profile tool on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerProfileTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_profile',
    description:
      'Read-only profile of an eraTW project tree: engine executables and emuera.config summary, '
      + 'variant/version constants from DIM.ERH, ERB/CSV scale, top-level ERB layout, variable '
      + 'families with their .als/.csv enumerations, 口上/魔改 presence, encoding spread, and '
      + 'policy hints. Missing files degrade to empty instead of failing.',
    parameters: {
      root: { type: 'string', description: 'Absolute project root; defaults to the configured gameRoot' },
      maxDirectories: { type: 'number', description: 'Directory rows to list; default 10, max 50' },
      maxFamilies: { type: 'number', description: 'Variable family rows to list; default 12, max 50' },
      encodingSampleCount: { type: 'number', description: 'ERB files sampled for encoding; default 30, max 500' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          root: { type: 'string' },
          profiledAt: { type: 'string' },
          engine: {
            type: 'object',
            additionalProperties: false,
            properties: {
              exeFiles: { type: 'array', items: { type: 'string' } },
              configFound: { type: 'boolean' },
              lazyLoadingCount: { type: 'number' },
            },
          },
          variant: {
            oneOf: [
              {
                type: 'object',
                additionalProperties: false,
                properties: {
                  nowVersion: { type: 'json' },
                  eraVersion: { type: 'json' },
                  subVersion: { type: 'json' },
                },
              },
              { type: 'null' },
            ],
          },
          scale: {
            type: 'object',
            additionalProperties: false,
            properties: {
              erbFileCount: { type: 'number' },
              csvFileCount: { type: 'number' },
              totalBytes: { type: 'number' },
            },
          },
          encoding: {
            type: 'object',
            additionalProperties: false,
            properties: {
              sampledFiles: { type: 'number' },
              utf8Bom: { type: 'number' },
              utf8: { type: 'number' },
              cp932: { type: 'number' },
              unknown: { type: 'number' },
            },
          },
          directories: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                fileCount: { type: 'number' },
                erbCount: { type: 'number' },
              },
            },
          },
          directoryCount: { type: 'number' },
          variableFamilies: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                alsEnumCount: { type: 'number' },
                csvEnumCount: { type: 'number' },
                sampleNames: { type: 'array', items: { type: 'string' } },
              },
            },
          },
          familyCount: { type: 'number' },
          characters: {
            type: 'object',
            additionalProperties: false,
            properties: { charaCsvCount: { type: 'number' } },
          },
          koujo: {
            type: 'object',
            additionalProperties: false,
            properties: { present: { type: 'boolean' }, personalDirCount: { type: 'number' } },
          },
          modding: {
            type: 'object',
            additionalProperties: false,
            properties: { moddingDirPresent: { type: 'boolean' } },
          },
          config: {
            type: 'object',
            additionalProperties: false,
            properties: {
              entryCount: { type: 'number' },
              entries: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: { key: { type: 'string' }, value: { type: 'string' } },
                },
              },
            },
          },
          hints: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: formatProfile(value as unknown as ProfileReport) }],
    },
    async execute(args, exec) {
      const root = args.root ?? (config.gameRoot === '' ? undefined : effectiveGameRoot(config.gameRoot, ''))
      if (root === undefined) {
        throw new ToolArgsError(['root: pass a project path, or set config.gameRoot'])
      }
      if (!isAbsolute(root)) {
        throw new ToolArgsError(['root: must be an absolute path'])
      }
      const maxDirectories = args.maxDirectories ?? DEFAULT_MAX_DIRECTORIES
      const maxFamilies = args.maxFamilies ?? DEFAULT_MAX_FAMILIES
      if (!Number.isFinite(maxDirectories) || maxDirectories <= 0 || maxDirectories > MAX_DIRECTORIES) {
        throw new ToolArgsError([`maxDirectories: must be between 1 and ${MAX_DIRECTORIES}`])
      }
      if (!Number.isFinite(maxFamilies) || maxFamilies <= 0 || maxFamilies > MAX_FAMILIES) {
        throw new ToolArgsError([`maxFamilies: must be between 1 and ${MAX_FAMILIES}`])
      }
      const encodingSampleCount = args.encodingSampleCount ?? 30
      if (!Number.isFinite(encodingSampleCount) || encodingSampleCount < 1 || encodingSampleCount > MAX_ENCODING_SAMPLES) {
        throw new ToolArgsError([`encodingSampleCount: must be between 1 and ${MAX_ENCODING_SAMPLES}`])
      }
      const options: ProfileOptions = {
        maxFileBytes: Math.max(1, Math.floor(config.maxBytes * 16)),
        encodingSampleCount: Math.floor(encodingSampleCount),
        ...(exec.signal ? { signal: exec.signal } : {}),
      }
      const profile = await profileProject(root, options)
      return toProfileReport(profile, Math.floor(maxDirectories), Math.floor(maxFamilies))
    },
  }))
}
