/**
 * Identity-domain tests: the mode text and the path classification that makes
 * the three write scopes real.
 */

import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { describe, test } from 'node:test'
import {
  classifyEraPath,
  effectiveGameRoot,
  ERA_IDENTITY_MODES,
  identityDescriptor,
  identityDirective,
  inferGameRootFromPath,
  isEraIdentityMode,
} from '../src/domain/identity.ts'

const ROOT = resolve(process.platform === 'win32' ? 'C:/era-root' : '/era-root')

describe('identity descriptors', () => {
  test('exposes the three modes in UI order', () => {
    assert.deepEqual(ERA_IDENTITY_MODES.map(item => item.id), ['self', 'persona', 'unrestricted'])
    assert.equal(identityDescriptor('persona').label, '口上（剧本）侧')
    assert.equal(identityDescriptor('unknown' as never).id, 'self')
  })

  test('the directive constrains scope, not style', () => {
    for (const mode of ['self', 'persona', 'unrestricted'] as const) {
      const text = identityDirective(mode)
      assert.match(text, /只约束可写文件范围/)
      assert.match(text, /不改变对话方式与任务风格/)
      assert.doesNotMatch(text, /人格/)
    }
  })

  test('recognises only the three ids', () => {
    assert.equal(isEraIdentityMode('self'), true)
    assert.equal(isEraIdentityMode('persona'), true)
    assert.equal(isEraIdentityMode('unrestricted'), true)
    assert.equal(isEraIdentityMode('admin'), false)
    assert.equal(isEraIdentityMode(undefined), false)
  })
})

describe('classifyEraPath', () => {
  test('classifies system scripts and CSV as self', () => {
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'ERB', 'SYSTEM.ERB')), 'self')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'CSV', 'Chara', 'Chara001.csv')), 'self')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'emuera.config')), 'self')
  })

  test('classifies persona directory segments as persona', () => {
    const target = join(ROOT, 'ERB', '口上・メッセージ関連', '個人口上', '001', 'TEST.ERB')
    assert.equal(classifyEraPath(ROOT, target), 'persona')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'scripts', 'KOJO', 'a.ERB')), 'persona')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'scripts', 'koujou', 'a.ERB')), 'persona')
  })

  test('classifies KOJO-style file names outside a persona directory', () => {
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'ERB', 'KOJO_MESSAGE.ERB')), 'persona')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'ERB', 'EVENT_MESSAGE.ERB')), 'persona')
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'ERB', 'CHARA_KOJO_X.ERB')), 'persona')
  })

  test('does not match persona keywords in the absolute workspace path', () => {
    const workspace = resolve(process.platform === 'win32' ? 'C:/口上工程/game' : '/口上工程/game')
    assert.equal(classifyEraPath(workspace, join(workspace, 'ERB', 'SYSTEM.ERB')), 'self')
    assert.equal(classifyEraPath(workspace, join(workspace, 'ERB', '口上', 'a.ERB')), 'persona')
  })

  test('honours explicit persona roots, absolute or relative', () => {
    const relativeRoot = 'ERB/CustomScripts'
    assert.equal(classifyEraPath(ROOT, join(ROOT, 'ERB', 'CustomScripts', 'x.ERB'), [relativeRoot]), 'persona')
    assert.equal(
      classifyEraPath(ROOT, join(ROOT, 'ERB', 'Other', 'x.ERB'), [relativeRoot]),
      'self',
    )
    const absoluteRoot = join(ROOT, 'ERB', 'Other')
    assert.equal(
      classifyEraPath(ROOT, join(ROOT, 'ERB', 'Other', 'x.ERB'), [absoluteRoot]),
      'persona',
    )
  })

  test('rejects paths outside the project root', () => {
    assert.equal(classifyEraPath(ROOT, join(ROOT, '..', 'other', 'x.ERB')), 'outside')
    assert.equal(classifyEraPath('', join(ROOT, 'ERB', 'SYSTEM.ERB')), 'outside')
    assert.equal(classifyEraPath(ROOT, 'ERB/SYSTEM.ERB'), 'outside')
  })

  test('treats the root itself as self, not persona', () => {
    assert.equal(classifyEraPath(ROOT, ROOT), 'self')
  })

  test('infers the project root from an ERB segment and prefers an explicit root', () => {
    const file = join(ROOT, 'ERB', '口上', 'A.ERB')
    assert.equal(inferGameRootFromPath(file), ROOT)
    assert.equal(effectiveGameRoot('', file), ROOT)
    assert.equal(effectiveGameRoot(join(ROOT, 'configured'), file), join(ROOT, 'configured'))
    assert.equal(inferGameRootFromPath(join(ROOT, 'other', 'A.ERB')), null)
    assert.equal(effectiveGameRoot('', join(ROOT, 'other', 'A.ERB')), '')
    const driveRoot = process.platform === 'win32' ? 'C:\\ERB\\A.ERB' : '/ERB/A.ERB'
    const expectedRoot = process.platform === 'win32' ? 'C:\\' : '/'
    assert.equal(inferGameRootFromPath(driveRoot), expectedRoot)
  })
})
