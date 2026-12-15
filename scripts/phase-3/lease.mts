import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { closeSync, lstatSync, openSync, readFileSync, realpathSync, unlinkSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { check, record } from '../phase-0/protocol.mts'
import { localDir, save } from '../phase-0/local.mts'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'
import { taskId } from '../phase-2/task.mts'

const isMissing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
const isTaken = (e: unknown) => (e as NodeJS.ErrnoException).code === 'EEXIST'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
type Lease = { schema: 'dotcode.lease.v1', owner: string, token: string, since: string, headAtAcquire: string }

function read(path: string) {
  try {
    const s = lstatSync(path)
    check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size <= 4096, 'unsafe lease file')
    const v = record(JSON.parse(readFileSync(path, 'utf8')))
    check(v.schema === 'dotcode.lease.v1' && typeof v.token === 'string' && uuid.test(v.token) &&
      typeof v.since === 'string' && typeof v.headAtAcquire === 'string', 'invalid lease record; do not overwrite')
    return { schema: v.schema, owner: taskId(v.owner), token: v.token, since: v.since, headAtAcquire: v.headAtAcquire } as Lease
  } catch (e) { if (isMissing(e)) return null; throw e }
}

function underGuard<T>(guard: string, action: () => T) {
  let fd: number
  try { fd = openSync(guard, 'wx') }
  catch (e) {
    if (isTaken(e)) throw new Error('lease mutation in progress or interrupted; no lease was changed')
    throw e
  }
  try { return action() }
  finally { closeSync(fd); unlinkSync(guard) }
}

function workspaceLease(workspace: string) {
  check(isAbsolute(workspace), 'specify the authorized absolute Git root')
  const repo = realpathSync(workspace)
  const key = createHash('sha256').update(process.platform === 'win32' ? repo.toLowerCase() : repo).digest('hex')
  const dir = localDir('.dotcode', 'leases')
  return { repo, lease: join(dir, key + '.json'), guard: join(dir, key + '.guard') }
}

export function leaseStatus(workspace: string) {
  const current = read(workspaceLease(workspace).lease)
  return current ? { held: true, owner: current.owner, since: current.since } : { held: false }
}

export function acquire(workspace: string, owner: string, validate?: () => void) {
  const { repo, lease, guard } = workspaceLease(workspace)
  taskId(owner)
  return underGuard(guard, () => {
    check(!read(lease), 'workspace already has a DotCode writer')
    validate?.()
    const snapshot = gitSnapshot(repo)
    const info: Lease = { schema: 'dotcode.lease.v1', owner, token: randomUUID(),
      since: new Date().toISOString(), headAtAcquire: snapshot.head }
    save(lease, info)
    return info
  })
}

// The caller may durably save a checkpoint before releasing; if it fails, the lease remains held.
export function release(workspace: string, token: string, beforeRelease?: () => void) {
  check(uuid.test(token), 'release requires the exact lease token')
  const { lease, guard } = workspaceLease(workspace)
  underGuard(guard, () => {
    const current = read(lease)
    check(current && timingSafeEqual(Buffer.from(token), Buffer.from(current.token)), 'lease token does not match')
    beforeRelease?.()
    unlinkSync(lease)
  })
}

function main() {
  const [command, ...args] = process.argv.slice(2)
  const { values } = parseArgs({ args, options: { repo: { type: 'string' }, task: { type: 'string' }, token: { type: 'string' } } })
  check(values.repo && isAbsolute(values.repo), 'specify the authorized absolute Git root')
  if (command === 'status') {
    check(!values.task && !values.token, 'unexpected status arguments')
    console.log(JSON.stringify(leaseStatus(values.repo)))
  } else if (command === 'acquire') {
    check(!values.token, 'unexpected token')
    console.log(JSON.stringify(acquire(values.repo, taskId(values.task))))
  } else if (command === 'release') {
    check(!values.task && values.token, 'release requires the exact lease token')
    release(values.repo, values.token)
    console.log('Released')
  } else throw new Error('usage: lease.mts acquire|release|status --repo <authorized-Git-root>')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()