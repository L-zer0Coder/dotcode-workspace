import { spawn, execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { check } from '../phase-0/protocol.mts'
import { root } from '../phase-0/local.mts'

const fixture = execFileSync(process.execPath, ['scripts/phase-0/dot-resume.mts', 'prepare'],
  { cwd: root, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim()
check(/^dot-resume-[0-9a-f-]{36}$/.test(fixture), 'invalid test fixture')
const repo = join(root, 'artifacts', 'phase-0', fixture, 'task-a')
const invoke = (cmd: string, ...args: string[]) => new Promise<{ status: number | null; out: string; err: string }>((ok, fail) => {
  const p = spawn(process.execPath, ['scripts/phase-3/lease.mts', cmd, '--repo', repo, ...args],
    { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 })
  let out = '', err = ''
  p.stdout.setEncoding('utf8').on('data', chunk => { out += chunk })
  p.stderr.setEncoding('utf8').on('data', chunk => { err += chunk })
  p.on('error', fail)
  p.on('close', status => ok({ status, out, err }))
})
const raced = await Promise.all([invoke('acquire', '--task', 'alpha'), invoke('acquire', '--task', 'beta')])
const winners = raced.filter(x => x.status === 0)
check(winners.length === 1 && raced.some(x => /workspace already has a DotCode writer|lease mutation in progress/.test(x.err)), 'more than one writer or unexpected error')
const hold = JSON.parse(winners[0]!.out) as { owner: string; token: string }
const live = await invoke('status')
check(live.status === 0 && JSON.parse(live.out).owner === hold.owner && !live.out.includes(hold.token), 'status wrong or leaked token')
const wrong = await invoke('release', '--token', '00000000-0000-0000-0000-000000000000')
check(wrong.status !== 0 && wrong.err.includes('lease token does not match'), 'wrong token was accepted')
check((await invoke('release', '--token', hold.token)).status === 0, 'valid release failed')
const again = await invoke('acquire', '--task', 'gamma')
check(again.status === 0, 'released slot could not be acquired again')
check((await invoke('release', '--token', JSON.parse(again.out).token)).status === 0, 'cleanup release failed')
check(JSON.parse((await invoke('status')).out).held === false, 'unexpected remaining lease')
console.log('PASS: two simultaneous writers, exactly one winner; wrong token rejected; release and reacquire passed.')