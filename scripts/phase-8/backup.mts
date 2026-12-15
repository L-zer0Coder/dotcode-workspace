import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { check, record } from '../phase-0/protocol.mts'
import { newRun, root, save } from '../phase-0/local.mts'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'
import { getCheckpoint, taskId, taskText, writeCheckpoint } from '../phase-2/task.mts'
import { leaseStatus } from '../phase-3/lease.mts'

const hash = (b: string) => createHash('sha256').update(b).digest('hex')
const parts = ['artifacts','phase-0']
function fromRun(run: string) {
  check(/^task-backup-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(run), 'invalid backup ID')
  let path = root
  for (const segment of [...parts,run]) {
    path = join(path,segment)
    const info = lstatSync(path)
    check(info.isDirectory() && !info.isSymbolicLink() && realpathSync(path) === path, 'unsafe backup path')
  }
  const f = join(path,'checkpoint.json')
  const info = lstatSync(f)
  check(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= 20_000, 'unsafe backup document')
  const envelope = record(JSON.parse(readFileSync(f,'utf8')))
  const checkpoint = record(envelope.payload)
  check(envelope.schema === 'dotcode.task-backup.v1' && envelope.sha256 === hash(JSON.stringify(checkpoint)),
    'backup contents fail checksum')
  return checkpoint
}
const clean = (git: Record<string, unknown>) => ['staged','unstaged','untracked','conflicts'].every(key => git[key] === 0)
const [command,...args] = process.argv.slice(2)
const { values } = parseArgs({ args, options: { id: {type:'string'}, backup: {type:'string'}, repo: {type:'string'} } })
if (command === 'save') {
  check(!values.backup && !values.repo, 'unexpected save flags')
  const cp = getCheckpoint(taskId(values.id))
  const status = gitSnapshot(cp.repository)
  check(clean(status) && JSON.stringify(cp.git) === JSON.stringify(status) && !leaseStatus(cp.repository).held,
    'save requires a current, clean checkpoint with no writer')
  const payload = { originTaskId: cp.taskId, originRevision: cp.revision, goal: cp.goal, next: cp.next, git: cp.git }
  const dir = newRun('task-backup')
  save(join(dir,'checkpoint.json'), { schema:'dotcode.task-backup.v1', sha256:hash(JSON.stringify(payload)), payload })
  console.log(JSON.stringify({ backup: dir.split(/[\\/]/).at(-1), id: cp.taskId, revision: cp.revision }))
} else if (command === 'restore') {
  check(values.backup && values.repo && isAbsolute(values.repo), 'restore requires backup ID and an authorized repository')
  const cp = fromRun(values.backup)
  const repo = realpathSync(values.repo)
  const status = gitSnapshot(repo)
  check(clean(status) && JSON.stringify(status) === JSON.stringify(record(cp.git)) && !leaseStatus(repo).held,
    'target must be the same clean branch and commit with no writer')
  const id = taskId(values.id)
  const result = writeCheckpoint(id,repo,taskText(cp.goal,240),taskText(cp.next,240),null)
  console.log(JSON.stringify(result))
} else throw new Error('usage: backup.mts save --id task | restore --id new-task --backup ID --repo absolute-root')