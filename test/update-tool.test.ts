/**
 * Tool-level updater tests: check/dryRun/apply/rollback through the registered
 * tool definitions using a local directory source (no network, temp roots).
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import type { Config } from '../src/config.ts'
import { writeUpdateState } from '../src/domain/update/state.ts'
import { registerUpdateTools } from '../src/tools/update.ts'
import { cleanupDir, makeState, tempDir, writeTree } from './update-fixture.ts'

const dirs: string[] = []
after(async () => {
  for (const dir of dirs) await cleanupDir(dir)
})

interface CapturedTool {
  name: string
  execute: (args: Record<string, unknown>, exec: Readonly<ToolExecution>) => Promise<Record<string, unknown>>
  output: { render: (args: Record<string, unknown>, value: Record<string, unknown>) => Array<{ type: string; text?: string }> }
}

function config(overrides: Partial<Config> = {}): Config {
  return {
    gameRoot: '',
    identity: 'self',
    personaRoots: [],
    requireWriteApproval: true,
    maxBytes: 262144,
    maxLogBytes: 4194304,
    globalMemory: true,
    ...overrides,
  }
}

function registerTools(cfg: Config): Map<string, CapturedTool> {
  const map = new Map<string, CapturedTool>()
  const ctx = { tools: { register: (tool: CapturedTool) => map.set(tool.name, tool) } }
  registerUpdateTools(ctx as never, cfg)
  return map
}

function execWithCwd(cwd?: string): Readonly<ToolExecution> {
  return (cwd === undefined ? {} : { agent: { session: { header: { cwd } } } }) as unknown as Readonly<ToolExecution>
}

describe('updater tools', () => {
  test('registers check/apply/rollback and runs the local-source flow end to end', async () => {
    const root = await tempDir('era-update-tool-')
    const upstream = await tempDir('era-update-tool-up-')
    dirs.push(root, upstream)
    await writeTree(root, { 'ERB/a.erb': 'old' })
    await writeTree(upstream, { 'ERB/a.erb': 'new' })
    await writeUpdateState(root, makeState({ 'ERB/a.erb': 'old' }, { sourcePath: upstream }))

    const tools = registerTools(config({ gameRoot: root }))
    assert.deepEqual([...tools.keys()].sort(), ['era_update_apply', 'era_update_check', 'era_update_rollback'])
    const check = tools.get('era_update_check')!
    const apply = tools.get('era_update_apply')!
    const rollback = tools.get('era_update_rollback')!
    const exec = execWithCwd()

    const checked = await check.execute({ localPath: upstream }, exec)
    assert.equal(checked.ok, true)
    assert.equal(checked.action, 'check')
    assert.equal(checked.gameRoot, root)
    const plan = checked.plan as { updated: string[]; planHash: string }
    assert.deepEqual(plan.updated, ['ERB/a.erb'])
    const checkText = check.output.render({ localPath: upstream }, checked)[0]?.text ?? ''
    assert.match(checkText, /检查完成/)
    assert.match(checkText, /将更新（1）/)
    assert.match(checkText, /ERB\/a\.erb/)
    assert.match(checkText, new RegExp(plan.planHash))

    const dry = await apply.execute({ localPath: upstream, expectedPlanHash: plan.planHash, dryRun: true }, exec)
    assert.equal(dry.ok, true)
    assert.equal(dry.action, 'dryRun')
    assert.match(String(dry.message), /预演（未写盘）/)
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'old')
    const dryText = apply.output.render({}, dry)[0]?.text ?? ''
    assert.match(dryText, /预演（未写盘）/)

    const applied = await apply.execute({ localPath: upstream, expectedPlanHash: plan.planHash }, exec)
    assert.equal(applied.ok, true)
    assert.equal(applied.action, 'apply')
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'new')
    const appliedText = apply.output.render({}, applied)[0]?.text ?? ''
    assert.match(appliedText, /更新完成/)
    assert.match(appliedText, /备份目录：/)

    const rolled = await rollback.execute({}, exec)
    assert.equal(rolled.ok, true)
    assert.equal(rolled.action, 'rollback')
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'old')
    const rollbackText = rollback.output.render({}, rolled)[0]?.text ?? ''
    assert.match(rollbackText, /已撤销更新/)
    assert.match(rollbackText, /状态：previous/)
  })

  test('reports readable errors: missing root, bad source, stale plan', async () => {
    const noRoot = registerTools(config())
    for (const name of ['era_update_check', 'era_update_apply', 'era_update_rollback']) {
      const result = await noRoot.get(name)!.execute({}, execWithCwd())
      assert.equal(result.ok, false)
      assert.equal(result.code, 'ERA_UPDATE_NO_ROOT')
      assert.match(String(result.message), /gameRoot/)
      const rendered = noRoot.get(name)!.output.render({}, result)[0]?.text ?? ''
      assert.match(rendered, /ERA_UPDATE_NO_ROOT/)
    }

    const root = await tempDir('era-update-tool-err-')
    const upstream = await tempDir('era-update-tool-err-up-')
    dirs.push(root, upstream)
    await writeTree(root, { 'ERB/a.erb': 'old' })
    await writeTree(upstream, { 'ERB/a.erb': 'new' })
    await writeUpdateState(root, makeState({ 'ERB/a.erb': 'old' }, { sourcePath: upstream }))
    const tools = registerTools(config({ gameRoot: root }))
    const exec = execWithCwd()

    const missing = await tools.get('era_update_check')!.execute({ localPath: join(root, 'nope') }, exec)
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'ERA_UPDATE_BAD_SOURCE')

    const stale = await tools.get('era_update_apply')!.execute({
      localPath: upstream,
      expectedPlanHash: 'f'.repeat(64),
    }, exec)
    assert.equal(stale.ok, false)
    assert.equal(stale.code, 'ERA_UPDATE_STALE_PLAN')
    assert.match(String(stale.message), /更新计划已过期/)
    assert.equal(await readFile(join(root, 'ERB/a.erb'), 'utf8'), 'old')

    const resolvedCwd = await registerTools(config()).get('era_update_check')!.execute({ localPath: upstream }, execWithCwd(root))
    assert.equal(resolvedCwd.ok, true, 'session workspace fallback resolves the game root')
  })
})