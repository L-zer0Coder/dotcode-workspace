import { createHash } from 'node:crypto'
import { realpathSync, readFileSync, lstatSync, readdirSync } from 'node:fs'
import { join, isAbsolute, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { check, record } from '../phase-0/protocol.mts'
import { localDir, root, save } from '../phase-0/local.mts'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'

export function taskId(value: unknown) {
  check(typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value) &&
    !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(value), 'invalid task ID')
  return value
}

export function taskText(value: unknown, limit: number) {
  check(typeof value === 'string' && value.trim() === value && value.length > 0 &&
    value.length <= limit && !/[\u0000-\u001f\u007f]/u.test(value), 'invalid single-line checkpoint field')
  return value
}

export function resumeLine(id: unknown) {
  return '继续 DotCode 任务 ' + taskId(id) + '。先核对本机检查点；不要启动 Work 或 Codex。'
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const help = 'usage: task.mts new|checkpoint|show|resume|list [--id task-id] [--repo absolute-root] [--goal goal] [--next next]'
const filename = /^([0-9]{8})\.json$/

function existing(...parts: string[]) {
  let dir = root
  for (const part of parts) {
    dir = join(dir, part)
    try {
      const s = lstatSync(dir)
      check(s.isDirectory() && !s.isSymbolicLink() && realpathSync(dir) === dir, 'unsafe task directory')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw e
    }
  }
  return dir
}

function decode(dir: string, name: string, id: string) {
  const f = join(dir, name)
  const s = lstatSync(f)
  check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size <= 16_384, 'unsafe checkpoint')
  const e = record(JSON.parse(readFileSync(f, 'utf8')))
  const p = record(e.checkpoint)
  check(e.sha256 === hash(JSON.stringify(p)) && p.schema === 'dotcode.task.v1' &&
    p.taskId === id && p.revision === Number(filename.exec(name)?.[1]), 'invalid checkpoint checksum or identity')
  return { e, p }
}

function latest(id: string, dir: string) {
  const files = readdirSync(dir).filter(s => filename.test(s)).sort()
  const end = files.at(-1)
  if (!end) return null
  check(files.length === Number(filename.exec(end)?.[1]), 'checkpoint sequence incomplete')
  return decode(dir, end, id).p
}


export function getCheckpoint(id: string) {
  const verified = taskId(id)
  const dir = existing('.dotcode', 'tasks', verified)
  const checkpoint = dir ? latest(verified, dir) : null
  check(checkpoint && typeof checkpoint.repository === 'string' && isAbsolute(checkpoint.repository) &&
    typeof checkpoint.revision === 'number' && Number.isSafeInteger(checkpoint.revision) &&
    typeof checkpoint.goal === 'string' && typeof checkpoint.next === 'string', 'task checkpoint missing or invalid')
  return { ...checkpoint, taskId: verified, repository: checkpoint.repository, revision: checkpoint.revision,
    goal: checkpoint.goal, next: checkpoint.next, git: record(checkpoint.git) }
}

export function writeCheckpoint(id: string, repo: string, goal: string, next: string, expected: unknown) {
  id = taskId(id)
  check(isAbsolute(repo), 'checkpoint requires an absolute Git root')
  const absolute = realpathSync(repo)
  const dir = localDir('.dotcode', 'tasks', id)
  const previous = latest(id, dir)
  check(previous ? previous.revision === expected && previous.repository === absolute : expected === null,
    'checkpoint changed or repository does not match')
  const revision = previous === null ? 1 : Number(previous.revision) + 1
  check(Number.isSafeInteger(revision) && revision <= 99_999_999, 'checkpoint sequence limit')
  const checkpoint = { schema: 'dotcode.task.v1', taskId: id, revision, repository: absolute,
    goal: taskText(goal,240), next: taskText(next,240), git: gitSnapshot(absolute), writtenAt: new Date().toISOString() }
  save(join(dir, String(revision).padStart(8, '0') + '.json'), { checkpoint, sha256: hash(JSON.stringify(checkpoint)) })
  return { taskId: id, revision }
}
function main() {
  const [command, ...args] = process.argv.slice(2)
  const { values } = parseArgs({ args, options: { id: { type: 'string' }, repo: { type: 'string' },
    goal: { type: 'string' }, next: { type: 'string' } } })
  if (command === 'list') {
    check(args.length === 0, help)
    const base = existing('.dotcode', 'tasks')
    if (!base) { console.log('[]'); return }
    const list = readdirSync(base, { withFileTypes: true }).filter(x => x.isDirectory() && !x.isSymbolicLink())
      .filter(x => /^[a-z][a-z0-9-]{0,39}$/.test(x.name)).map(x => latest(taskId(x.name), existing('.dotcode', 'tasks', x.name)!))
      .filter(Boolean).map(x => ({ id: x!.taskId, goal: x!.goal, next: x!.next, revision: x!.revision }))
    console.log(JSON.stringify(list, null, 2))
    return
  }
  check(command === 'new' || command === 'checkpoint' || command === 'show' || command === 'resume', help)
  const id = taskId(values.id)
  const found = existing('.dotcode', 'tasks', id)
  const previous = found ? latest(id, found) : null
  if (command === 'show' || command === 'resume') {
    check(previous && !values.repo && !values.goal && !values.next, 'unknown task or unexpected options')
    if (command === 'resume') {
      check(typeof previous.repository === 'string' && isAbsolute(previous.repository), 'invalid checkpoint path')
      check(JSON.stringify(previous.git) === JSON.stringify(gitSnapshot(previous.repository)),
        'repository HEAD or status has changed; review before continuing')
    }
    console.log(JSON.stringify({ ...previous, ...(command === 'resume' ? { continuation: resumeLine(id) } : {}) }, null, 2))
    return
  }

  check(command === 'new' ? previous === null : previous !== null, 'task already exists or is missing')
  const repo = command === 'new' ? values.repo : previous?.repository
  check(typeof repo === 'string' && isAbsolute(repo) && (command === 'new' || !values.repo),
    'new tasks require an authorized absolute repository; existing task paths cannot change')
  const absolute = realpathSync(repo)
  const goal = taskText(values.goal ?? previous?.goal, 240)
  const next = taskText(values.next, 240)
  console.log(JSON.stringify(writeCheckpoint(id, absolute, goal, next, previous?.revision ?? null)))

}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
