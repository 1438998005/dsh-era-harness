import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import { inspectConsoleLog } from '../src/domain/engine/consoleLog.ts'

async function writeConsole(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

describe('inspectConsoleLog', () => {
  test('returns undefined when the console dump has not been written', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-console-'))
    try {
      const path = join(dir, 'debug', 'console.log')
      assert.equal(await inspectConsoleLog(path), undefined)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('reads the whole overwritten dump from an existing file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-console-'))
    try {
      const path = join(dir, 'debug', 'console.log')
      const existing = 'existing header\nold warning\n'
      await writeConsole(path, existing)

      const source = await inspectConsoleLog(path)
      assert.ok(source !== undefined)

      const rewritten = 'rewritten header\nrewritten warning\n'
      await writeConsole(path, rewritten)
      const text = await source.read(path)

      assert.equal(text, rewritten)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('treats a second launch after the pre-existing dump as the current session', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-console-'))
    try {
      const path = join(dir, 'debug', 'console.log')
      await writeConsole(path, 'old session warning\n')
      const source = await inspectConsoleLog(path)
      assert.ok(source !== undefined)

      await writeConsole(path, 'current session warning\n')
      const text = await source.read(path)

      assert.equal(text, 'current session warning\n')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
