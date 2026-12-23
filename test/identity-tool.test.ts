/**
 * Identity tool tests: the report must be honest about configuration and must
 * classify both sides without mutating anything.
 */

import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { describe, test } from 'node:test'
import type { Config } from '../src/config.ts'
import { buildIdentityReport, formatIdentityReport, pathKindLabel } from '../src/tools/identity.ts'

const ROOT = resolve(process.platform === 'win32' ? 'C:/era-root' : '/era-root')

function config(overrides: Partial<Config> = {}): Config {
  return {
    gameRoot: ROOT,
    identity: 'self',
    personaRoots: [],
    requireWriteApproval: true,
    maxBytes: 262144,
    maxLogBytes: 4194304,
    globalMemory: true,
    ...overrides,
  }
}

describe('era_identity report', () => {
  test('reports the active mode and its scope', () => {
    const report = buildIdentityReport(config({ identity: 'persona' }))
    assert.equal(report.mode, 'persona')
    assert.equal(report.label, '口上（剧本）侧')
    assert.equal(report.gameRootConfigured, true)
    assert.equal(report.path, '')
    assert.match(formatIdentityReport(report), /当前身份：口上（剧本）侧/)
  })

  test('classifies a persona path and explains the crossing', () => {
    const target = join(ROOT, 'ERB', '口上', 'A.ERB')
    const report = buildIdentityReport(config(), target)
    assert.equal(report.pathKind, 'persona')
    const text = formatIdentityReport(report)
    assert.match(text, /归属：口上侧/)
    assert.match(text, /转人工确认/)
  })

  test('classifies a system path as self', () => {
    const report = buildIdentityReport(config(), join(ROOT, 'ERB', 'SYSTEM.ERB'))
    assert.equal(report.pathKind, 'self')
    assert.equal(pathKindLabel('self'), '本体侧')
  })

  test('auto-detects the root from an ERB path when gameRoot is missing', () => {
    const report = buildIdentityReport(config({ gameRoot: '' }), join(ROOT, 'ERB', 'SYSTEM.ERB'))
    assert.equal(report.gameRootConfigured, false)
    assert.equal(report.rootSource, 'inferred')
    assert.equal(report.resolvedRoot, ROOT)
    assert.equal(report.pathKind, 'self')
    assert.match(formatIdentityReport(report), /自动识别/)
  })

  test('is honest when neither config nor path yields a root', () => {
    const report = buildIdentityReport(config({ gameRoot: '' }), join(ROOT, 'other', 'A.ERB'))
    assert.equal(report.rootSource, 'none')
    assert.equal(report.pathKind, 'outside')
    assert.match(formatIdentityReport(report), /无法从路径识别/)
  })

  test('unrestricted says the write is allowed but still backed up', () => {
    const report = buildIdentityReport(config({ identity: 'unrestricted' }), join(ROOT, 'ERB', 'SYSTEM.ERB'))
    assert.match(formatIdentityReport(report), /权限全开：可直接写/)
    assert.match(formatIdentityReport(report), /仍会备份/)
  })
})
