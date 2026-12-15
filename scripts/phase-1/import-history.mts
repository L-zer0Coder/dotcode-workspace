import { execFileSync } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { check, record } from '../phase-0/protocol.mts'
import { root } from '../phase-0/local.mts'
import { gitSnapshot } from './git-snapshot.mts'

function invoke(script: string, args: string[]) {
  try {
    return execFileSync(process.execPath, [join(root, 'scripts', 'phase-0', script), ...args],
      { cwd: root, timeout: 180_000, maxBuffer: 1_048_576, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim()
  } catch {
    throw new Error('step failed: ' + script + '; check the authorized source, local CLI and matching protocol schema')
  }
}

const { values } = parseArgs({ options: {
  cli: { type: 'string' }, 'thread-id': { type: 'string' }, repo: { type: 'string' }
} })
const { cli, 'thread-id': id, repo } = values
check(cli && id && repo && isAbsolute(cli) && isAbsolute(repo), 'required: --cli <absolute> --thread-id <UUID> --repo <absolute>')
check(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id), 'invalid thread UUID')

const initial = gitSnapshot(repo)
const output = record(JSON.parse(invoke('probe.mts', ['--cli', cli, '--thread-id', id, '--repo', repo])))
check(typeof output.directory === 'string' && /^selected-[0-9a-f-]{36}$/.test(output.directory), 'invalid probe directory')
const pack = invoke('real-handoff.mts', ['prepare', output.directory, repo])
check(/^selected-handoff-[0-9a-f-]{36}$/.test(pack), 'invalid handoff directory')
const verified = record(JSON.parse(invoke('real-handoff.mts', ['verify', pack, repo])))
const result = record(output.result)
check(verified.verified === true && result.turns === verified.turns &&
  result.latestTurnItems === verified.sampledItems, 'coverage mismatch')
check(JSON.stringify(initial) === JSON.stringify(gitSnapshot(repo)), 'source changed since import started; discard this package')
console.log(JSON.stringify({ bundle: pack, turns: verified.turns, latestTurnItems: verified.sampledItems,
  turnPages: result.turnPages, itemPages: result.itemPages, readOnly: true }))
