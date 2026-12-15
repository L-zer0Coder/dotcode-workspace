import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { check, record } from '../phase-0/protocol.mts'
import { localDir, save } from '../phase-0/local.mts'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'
import { getCheckpoint, taskId, taskText, writeCheckpoint } from '../phase-2/task.mts'
import { acquire, leaseStatus, release } from './lease.mts'

const valid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const [command, ...args] = process.argv.slice(2)
const { values } = parseArgs({ args, options: { id: { type: 'string' }, session: { type: 'string' }, next: { type: 'string' } } })
const id = taskId(values.id)
const checkpoint = getCheckpoint(id)
const workspace = checkpoint.repository
const identical = () => JSON.stringify(checkpoint.git) === JSON.stringify(gitSnapshot(workspace))
const clean = (snapshot: Record<string, unknown>) => ['staged','unstaged','untracked','conflicts'].every(key => snapshot[key] === 0)
const dir = localDir('.dotcode', 'sessions')

if (command === 'status') {
  check(!values.session && !values.next, 'unexpected status flags')
  console.log(JSON.stringify({ id, revision: checkpoint.revision, gitMatches: identical(), writer: leaseStatus(workspace) }))
} else if (command === 'begin') {
  check(!values.session && !values.next, 'unexpected begin flags')
  // Current status snapshots do not hash dirty file contents. Require a clean Git baseline
  // rather than claiming an unchanged status guarantees an unchanged file.
  check(clean(checkpoint.git), 'begin requires a clean checkpoint; preserve or commit changes after review')
  const sessionId = randomUUID()
  const lease = acquire(workspace, id, () => {
    check(getCheckpoint(id).revision === checkpoint.revision && identical(), 'stale checkpoint; review before continuing')
  })
  try {
    save(join(dir, sessionId + '.json'), { schema: 'dotcode.session.v1', sessionId, id, workspace,
      revision: checkpoint.revision, token: lease.token, baseline: checkpoint.git })
  } catch (e) {
    release(workspace, lease.token)
    throw e
  }
  console.log(JSON.stringify({ id, sessionId, revision: checkpoint.revision, goal: checkpoint.goal, next: checkpoint.next }))
} else if (command === 'finish' || command === 'abort') {
  check(values.session && valid.test(values.session), 'pass the local session ID')
  const path = join(dir, values.session + '.json')
  const s = lstatSync(path)
  check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size <= 12_000, 'unsafe session receipt')
  const session = record(JSON.parse(readFileSync(path,'utf8')))
  check(session.schema === 'dotcode.session.v1' && session.sessionId === values.session &&
    session.id === id && session.workspace === workspace && typeof session.token === 'string',
    'receipt does not match this task')
  const next = command === 'finish' ? taskText(values.next,240) : null
  check(command === 'finish' || !values.next, 'abort takes no next action')
  let revision = checkpoint.revision
  release(workspace, session.token, () => {
    const latest = getCheckpoint(id)
    // A crash between checkpoint save and lease release can leave one successor.
    const base = session.revision
    if (command === 'abort') {
      check(latest.revision === base && JSON.stringify(session.baseline) === JSON.stringify(gitSnapshot(workspace)),
        'cannot abort changed work; finish after preserving it')
    } else if (latest.revision === base) {
      const state = gitSnapshot(workspace)
      check(clean(state), 'finish requires a clean committed workspace; lease kept')
      revision = writeCheckpoint(id, workspace, latest.goal, next!, base).revision
    } else {
      check(typeof base === 'number' && latest.revision === base + 1 && latest.next === next &&
        clean(latest.git) && JSON.stringify(latest.git) === JSON.stringify(gitSnapshot(workspace)),
        'checkpoint changed unexpectedly; lease kept')
      revision = latest.revision
    }
  })
  unlinkSync(path)
  console.log(JSON.stringify({ id, revision, released: true }))
} else throw new Error('usage: session.mts begin|status|finish|abort --id task [--session ID] [--next text]')