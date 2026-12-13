import { CliDebugSession } from '../lib/domain/engine/clidebug.js'

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`)
  return index < 0 ? fallback : process.argv[index + 1] ?? fallback
}

const exe = arg('exe')
if (!exe) {
  console.error('usage: node scripts/smoke-engine.mjs --exe <Emuera.exe> [--game-root <dir>]')
  process.exit(2)
}

const session = CliDebugSession.spawn(exe, [])

async function probe(label, command) {
  try {
    const result = await session.request(command, 5_000)
    console.log(JSON.stringify({ stage: label, ok: true, result }).slice(0, 1_200))
  } catch (error) {
    console.error(JSON.stringify({ stage: label, ok: false, error: String(error) }).slice(0, 1_200))
  }
}

try {
  await session.waitHello(15_000)
  console.log(JSON.stringify({ stage: 'hello', hello: session.getHello() }))
  await new Promise(resolve => setTimeout(resolve, 1_000))
  await session.waitForEvent(event => event.type === 'wait', 15_000)

  await probe('state', { cmd: 'state' })
  await probe('screen', { cmd: 'screen', lines: 20 })
  await probe('buttons', { cmd: 'buttons' })
  await probe('log-empty', { cmd: 'log' })
  await probe('log-lines', { cmd: 'log', lines: 50 })

  console.log(JSON.stringify({
    stage: 'snapshot',
    events: session.snapshotEvents(30).map(event => event.type),
    recentOutput: session.recentOutput(4_096),
    stderr: session.outputSources[1]?.read(0).text,
  }))
} finally {
  await session.quit(3_000)
  session.dispose()
  console.log(JSON.stringify({ stage: 'closed', exited: session.isExited(), exitCode: session.getExitCode(), killed: session.wasKilled() }))
}
