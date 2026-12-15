import { execFileSync } from 'node:child_process'
import { lstatSync, realpathSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, normalize, join } from 'node:path'
import { check, identifier, record } from './protocol.mts'
import { digest, root, newRun, save } from './local.mts'

const token = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const files = ['history.json', 'git.json', 'context.json'] as const

function directory(name: string, prefix: string) {
  check(new RegExp('^' + prefix + '-' + token + '$').test(name), 'invalid run ID')
  let p = root
  for (const part of ['artifacts', 'phase-0', name]) {
    p = join(p, part)
    const stat = lstatSync(p)
    check(stat.isDirectory() && !stat.isSymbolicLink() && realpathSync(p) === p, 'unsafe run directory')
  }
  return p
}

function read(dir: string, name: string) {
  const p = join(dir, name)
  const stat = lstatSync(p)
  check(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink() && stat.size <= 2_097_152, 'unsafe input file')
  return readFileSync(p)
}
const object = (bytes: Buffer) => record(JSON.parse(bytes.toString('utf8')))
function timestamp(value: unknown) {
  check(value === null || Number.isSafeInteger(value), 'invalid timestamp')
  return value
}

function history(run: string, repo: string) {
  const dir = directory(run, 'selected')
  const evidence = object(read(dir, 'protocol.json'))
  const index = object(read(dir, 'index.json'))
  check(isAbsolute(repo) && index.workspaceBinding === digest(realpathSync(repo)), 'repository does not match selected probe')
  const result = record(evidence.result)
  check(evidence.mode === 'selected' && evidence.exitCode === 0 && result.realThreadVerified === true &&
    result.listCount === 1 && Array.isArray(index.turns) && Array.isArray(index.items), 'no successful selected probe')
  check(result.turns === index.turns.length && result.latestTurnItems === index.items.length, 'wrong index counts')
  const turns = index.turns.map(row => {
    const x = record(row)
    return { id: identifier(x.id), status: identifier(x.status), startedAt: timestamp(x.startedAt),
      completedAt: timestamp(x.completedAt) }
  })
  const sampledTurn = identifier(index.sampledTurn)
  check(turns.at(-1)?.id === sampledTurn && new Set(turns.map(x => x.id)).size === turns.length, 'invalid turn index')
  const items = index.items.map(row => {
    const x = record(row)
    check(x.turnId === sampledTurn, 'item does not belong to sampled turn')
    return { id: identifier(x.id), type: identifier(x.type), startedAtMs: timestamp(x.startedAtMs),
      completedAtMs: timestamp(x.completedAtMs) }
  })
  check(new Set(items.map(x => x.id)).size === items.length, 'duplicate item')
  return { id: identifier(index.id), updatedAt: timestamp(index.updatedAt),
    status: identifier(index.status), turns, sampledTurn, items }
}

function snapshot(path: string) {
  check(isAbsolute(path), 'use the authorized absolute repository path')
  const repo = realpathSync(path)
  const git = (...args: string[]) => execFileSync('git', [
    '--no-optional-locks', '-C', repo, '-c', 'core.fsmonitor=false', ...args
  ], { windowsHide: true, timeout: 15_000, stdio: 'pipe', maxBuffer: 8_388_608 })
  check(normalize(git('rev-parse', '--show-toplevel').toString().trim()) === repo, 'not a repository root')
  const head = git('rev-parse', 'HEAD').toString().trim()
  const status = git('status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all')
  const rows = status.toString('utf8').split('\0').filter(Boolean)
  const branch = git('branch', '--show-current').toString().trim()
  check(git('rev-parse', 'HEAD').toString().trim() === head, 'HEAD moved while capturing')
  return {
    repo: basename(repo), head, branch, porcelainSha256: digest(status),
    staged: rows.filter(row => row[0] !== ' ' && row[0] !== '?').length,
    unstaged: rows.filter(row => row[1] !== ' ' && row[0] !== '?').length,
    untracked: rows.filter(row => row.startsWith('?? ')).length,
  }
}

function prepare(run: string, repo: string) {
  const indexed = history(run, repo)
  const git = snapshot(repo)
  const after = snapshot(repo)
  check(JSON.stringify(git) === JSON.stringify(after), 'repository changed during capture')
  const dir = newRun('selected-handoff')
  save(join(dir, 'history.json'), indexed)
  save(join(dir, 'git.json'), git)
  save(join(dir, 'context.json'), {
    mode: 'observational-read-only',
    goal: 'Validate a real selected history index against a read-only Git status snapshot.',
    historyCoverage: 'All turn metadata; item metadata for the latest indexed turn only.',
    limitation: 'No chat text, tool output, repository paths, patches, or file contents.',
    next: 'Dot independently verifies the package, source history index and unchanged Git status.',
  })
  const hashes = Object.fromEntries(files.map(name => [name, digest(read(dir, name))]))
  save(join(dir, 'manifest.json'), { schema: 'dotcode.phase0.selected-handoff.v1', source: run, hashes })
  console.log(basename(dir))
}

function verify(run: string, repo: string) {
  const dir = directory(run, 'selected-handoff')
  const m = object(read(dir, 'manifest.json'))
  check(m.schema === 'dotcode.phase0.selected-handoff.v1' && typeof m.source === 'string', 'wrong manifest')
  const h = record(m.hashes)
  check(Object.keys(h).length === files.length, 'wrong file set')
  for (const file of files) check(h[file] === digest(read(dir, file)), 'checksum mismatch: ' + file)
  const expected = history(m.source, repo)
  check(JSON.stringify(object(read(dir, 'history.json'))) === JSON.stringify(expected), 'source index differs')
  const current = snapshot(repo)
  check(JSON.stringify(object(read(dir, 'git.json'))) === JSON.stringify(current), 'Git status or HEAD differs')
  console.log(JSON.stringify({ verified: true, turns: expected.turns.length, sampledItems: expected.items.length,
    staged: current.staged, unstaged: current.unstaged, untracked: current.untracked }))
}

const [cmd, run, repo, ...extra] = process.argv.slice(2)
check(run && repo && extra.length === 0, 'Usage: real-handoff.mts prepare|verify <run> <absolute-repo>')
if (cmd === 'prepare') prepare(run, repo)
else if (cmd === 'verify') verify(run, repo)
else throw new Error('unknown command')
