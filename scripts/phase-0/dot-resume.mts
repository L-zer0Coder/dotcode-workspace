import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, lstatSync, realpathSync, readdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { check, record } from './protocol.mts'
import { digest, newRun, root, save } from './local.mts'

const definitions = {
  'task-a': { goal: 'Add the missing second line to the greeting.', branch: 'fixture/a',
    file: 'greeting.txt', initial: 'hello\n', expected: 'hello\nfrom dot\n' },
  'task-b': { goal: 'Keep the search document untouched in the task A exercise.', branch: 'fixture/b',
    file: 'search.txt', initial: 'search baseline\n', expected: 'search baseline\n' },
} as const
type TaskId = keyof typeof definitions
const ids: TaskId[] = ['task-a', 'task-b']
const fixtureFiles = ['bundle.json', 'sha256.txt'] as const
const parent = join(root, 'artifacts', 'phase-0')

function safeDir(path: string) {
  const s = lstatSync(path)
  check(s.isDirectory() && !s.isSymbolicLink() && realpathSync(path) === path, 'unsafe fixture directory')
  return path
}

function fixtureFile(dir: string, name: string) {
  const path = join(dir, name)
  const s = lstatSync(path)
  check(s.isFile() && !s.isSymbolicLink() && s.nlink === 1 && s.size <= 32_768, 'unsafe fixture file')
  return path
}

function git(repo: string, hooks: string, ...args: string[]) {
  return execFileSync('git', [
    '-C', repo, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
    '-c', 'user.name=DotCode Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.hooksPath=' + hooks, ...args
  ], { windowsHide: true, timeout: 10000, stdio: 'pipe', encoding: 'utf8' })
}

function snapshot(dir: string, id: TaskId) {
  const repo = safeDir(join(dir, id))
  const hooks = safeDir(join(dir, 'empty-hooks'))
  check(readdirSync(hooks).length === 0, 'fixture hooks directory must stay empty')
  safeDir(join(repo, '.git'))
  check(git(repo, hooks, 'rev-parse', '--show-prefix').trim() === '', 'not fixture repository root')
  check(git(repo, hooks, 'remote').trim() === '', 'unexpected fixture remote')
  return {
    branch: git(repo, hooks, 'branch', '--show-current').trim(),
    head: git(repo, hooks, 'rev-parse', 'HEAD').trim(),
    status: git(repo, hooks, 'status', '--porcelain=v1', '--untracked-files=all').trimEnd(),
    hash: digest(readFileSync(fixtureFile(repo, definitions[id].file))),
  }
}

function prepare() {
  const dir = newRun('dot-resume')
  const hooks = join(dir, 'empty-hooks')
  mkdirSync(hooks)
  for (const id of ids) {
    const def = definitions[id]
    const repo = join(dir, id)
    mkdirSync(repo)
    git(repo, hooks, 'init', '-b', def.branch)
    save(join(repo, def.file), def.initial)
    git(repo, hooks, 'add', '--', def.file)
    git(repo, hooks, 'commit', '-m', 'Fixture baseline')
  }
  const tasks = Object.fromEntries(ids.map(id => {
    const d = definitions[id]
    return [id, { goal: d.goal, file: d.file, ...snapshot(dir, id) }]
  }))
  save(join(dir, fixtureFiles[0]), { schema: 'dotcode.phase0.dot-resume.v1', source: 'local-fixture',
    run: basename(dir), tasks })
  save(join(dir, fixtureFiles[1]), digest(readFileSync(join(dir, fixtureFiles[0]))) + '\n')
  console.log(basename(dir))
}

function load(run: string) {
  check(/^dot-resume-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(run), 'invalid fixture run ID')
  safeDir(join(root, 'artifacts'))
  safeDir(parent)
  const dir = safeDir(join(parent, run))
  const bundlePath = fixtureFile(dir, fixtureFiles[0])
  const bytes = readFileSync(bundlePath)
  const hash = readFileSync(fixtureFile(dir, fixtureFiles[1]), 'utf8').trim()
  check(digest(bytes) === hash, 'checkpoint checksum mismatch')
  const bundle = record(JSON.parse(bytes.toString('utf8')))
  check(bundle.schema === 'dotcode.phase0.dot-resume.v1' && bundle.source === 'local-fixture' &&
    bundle.run === run, 'invalid fixture checkpoint')
  return { dir, run, tasks: record(bundle.tasks) }
}

function inspect(run: string, requested: string) {
  check(requested === 'task-a' || requested === 'task-b', 'unknown fixture task')
  const { dir, tasks } = load(run)
  const d = definitions[requested]
  const checkpoint = record(tasks[requested])
  const actual = snapshot(dir, requested)
  check(checkpoint.goal === d.goal && checkpoint.file === d.file &&
    checkpoint.branch === d.branch && checkpoint.status === '' &&
    checkpoint.head === actual.head && actual.branch === d.branch &&
    actual.status === '' && actual.hash === checkpoint.hash && actual.hash === digest(d.initial),
    'checkpoint is stale or does not match this fixture')
  console.log(JSON.stringify({ task: requested, checkpoint, nextFile: join(dir, requested, d.file) }))
}

function verify(run: string) {
  const { dir, tasks } = load(run)
  for (const id of ids) {
    const d = definitions[id]
    const checkpoint = record(tasks[id])
    const actual = snapshot(dir, id)
    check(actual.branch === checkpoint.branch && actual.head === checkpoint.head, 'fixture base moved')
    const expectedStatus = id === 'task-a' ? ' M ' + d.file : ''
    check(actual.status === expectedStatus && actual.hash === digest(d.expected), 'unexpected fixture result: ' + id)
  }
  console.log('PASS: task A resumed from its checkpoint; task B, both HEADs and index entries unchanged.')
}

const [command, run, requested, ...extra] = process.argv.slice(2)
if (command === 'prepare' && !run) prepare()
else if (command === 'inspect' && run && requested && extra.length === 0) inspect(run, requested)
else if (command === 'verify' && run && !requested) verify(run)
else throw new Error('Usage: dot-resume.mts prepare | inspect <run> <task-a|task-b> | verify <run>')
