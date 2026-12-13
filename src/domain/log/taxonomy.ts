/**
 * Engine message taxonomy.
 *
 * Ported from `era-harness-core/src/log/taxonomy.ts`. The rules encode the exact
 * message wording Emuera emits, so the strings below are engine text, not
 * project text — they are required for classification and contain no dialogue.
 *
 * @module dsh-era-harness/domain/log/taxonomy
 */

import type { DiagnosticKind } from './types.ts'

/** A classified message plus whatever detail could be extracted from it. */
export interface Classification {
  kind: DiagnosticKind
  identifier?: string | undefined
  functionName?: string | undefined
  argIndex?: number | undefined
}

type Matcher = (message: string) => Classification | null

const RULES: Array<{ kind: DiagnosticKind; match: Matcher }> = [
  {
    kind: 'unresolved-identifier',
    match: (msg) => {
      const m = /^无法解析的标识符"(.+)"$/.exec(msg)
      return m ? { kind: 'unresolved-identifier', identifier: m[1] } : null
    },
  },
  {
    kind: 'variable-not-in-function',
    match: (msg) => {
      const m = /^变量"(.+)"未在此函数中定义/.exec(msg)
      return m ? { kind: 'variable-not-in-function', identifier: m[1] } : null
    },
  },
  {
    kind: 'continue-outside-loop',
    match: (msg) => (/语法以外使用了"CONTINUE"/.test(msg) ? { kind: 'continue-outside-loop' } : null),
  },
  {
    kind: 'missing-next',
    match: (msg) => (/^缺少"FOR"对应的"NEXT"/.test(msg) ? { kind: 'missing-next' } : null),
  },
  {
    kind: 'callf-non-function',
    match: (msg) => {
      const m = /对未被标记为#FUNCTION的函数"(@?[^"]*)"/.exec(msg)
      return m ? { kind: 'callf-non-function', functionName: m[1] } : null
    },
  },
  {
    kind: 'unparseable-line',
    match: (msg) => (/^无法解析的行$/.test(msg) ? { kind: 'unparseable-line' } : null),
  },
  {
    kind: 'hash-line-not-after-declaration',
    match: (msg) =>
      /^#行只能在函数声明后立刻使用/.test(msg) ? { kind: 'hash-line-not-after-declaration' } : null,
  },
  {
    kind: 'skipend-missing',
    match: (msg) => (/\[SKIPEND\]不存在/.test(msg) ? { kind: 'skipend-missing' } : null),
  },
  {
    kind: 'chara-array-too-many-args',
    match: (msg) => {
      const m = /角色一维数组变量"(.+)"的参数过多/.exec(msg)
      return m ? { kind: 'chara-array-too-many-args', identifier: m[1] } : null
    },
  },
  {
    kind: 'unclosed-triple-quote',
    match: (msg) => (/没有闭合的"""/.test(msg) ? { kind: 'unclosed-triple-quote' } : null),
  },
  {
    kind: 'arg-type-mismatch',
    match: (msg) => {
      const m = /不能将"(@?[^"]*)"的第(\d+)个参数/.exec(msg)
      return m ? { kind: 'arg-type-mismatch', functionName: m[1], argIndex: Number(m[2]) } : null
    },
  },
  {
    kind: 'unmatched-percent',
    match: (msg) => (/发现没有对应'%'的'%'/.test(msg) ? { kind: 'unmatched-percent' } : null),
  },
  {
    kind: 'text-after-command',
    match: (msg) => (/以命令开始的行在命令后有/.test(msg) ? { kind: 'text-after-command' } : null),
  },
  // These recurring message classes dominate real project warning volume, so they must
  // not fall into `other`.
  {
    kind: 'percent-expr-not-string',
    match: (msg) => (/^%%中的表达式结果不是字符串/.test(msg) ? { kind: 'percent-expr-not-string' } : null),
  },
  {
    kind: 'case-outside-selectcase',
    match: (msg) => (/^case的议论型selectcase一致吗/.test(msg) ? { kind: 'case-outside-selectcase' } : null),
  },
]

/**
 * Classify one engine message.
 * @param message - message text without the location prefix.
 * @returns the classification, `other` when no rule matches.
 */
export function classify(message: string): Classification {
  for (const rule of RULES) {
    const hit = rule.match(message)
    if (hit) return hit
  }
  return { kind: 'other' }
}

/** Aggregate counts for a diagnostic list. */
export interface DiagnosticSummary {
  total: number
  byKind: Record<string, number>
  bySeverity: Record<string, number>
  /** Identifiers ordered by occurrence, most frequent first. */
  byIdentifier: Array<{ identifier: string; count: number }>
  /** Files ordered by occurrence, most frequent first. */
  byFile: Array<{ file: string; count: number }>
}

/**
 * Summarise diagnostics by kind, severity, identifier and file.
 * @param diagnostics - parsed diagnostics.
 * @returns counts, with identifiers and files sorted by frequency.
 */
export function summarizeDiagnostics(
  diagnostics: Array<{ kind: string; severity: number; file: string; identifier?: string }>,
): DiagnosticSummary {
  const byKind: Record<string, number> = {}
  const bySeverity: Record<string, number> = {}
  const identifierCount = new Map<string, number>()
  const fileCount = new Map<string, number>()
  for (const d of diagnostics) {
    byKind[d.kind] = (byKind[d.kind] ?? 0) + 1
    bySeverity[String(d.severity)] = (bySeverity[String(d.severity)] ?? 0) + 1
    fileCount.set(d.file, (fileCount.get(d.file) ?? 0) + 1)
    if (d.identifier !== undefined) {
      identifierCount.set(d.identifier, (identifierCount.get(d.identifier) ?? 0) + 1)
    }
  }
  const byIdentifier = [...identifierCount.entries()]
    .map(([identifier, count]) => ({ identifier, count }))
    .sort((a, b) => b.count - a.count)
  const byFile = [...fileCount.entries()]
    .map(([file, count]) => ({ file, count }))
    .sort((a, b) => b.count - a.count)
  return { total: diagnostics.length, byKind, bySeverity, byIdentifier, byFile }
}
