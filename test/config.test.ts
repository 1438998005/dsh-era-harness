/**
 * Configuration schema guards: byte caps must never be zero or negative, or a
 * read would be asked to allocate a zero-length buffer and silently return
 * empty text.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { Config } from '../src/config.ts'

describe('Config byte caps', () => {
  test('accepts the documented defaults', () => {
    const config = Config({} as never)
    assert.equal(config.maxBytes, 262144)
    assert.equal(config.maxLogBytes, 4194304)
    assert.equal(config.baselineDir, '')
    assert.equal(config.globalMemory, true)
    assert.equal(Config({ globalMemory: false } as never).globalMemory, false)
  })

  test('rejects zero and negative read caps', () => {
    assert.throws(() => Config({ maxBytes: 0 } as never))
    assert.throws(() => Config({ maxBytes: -1 } as never))
    assert.throws(() => Config({ maxLogBytes: 0 } as never))
    assert.throws(() => Config({ maxLogBytes: -1 } as never))
  })
})
