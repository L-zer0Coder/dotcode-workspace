import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from './protocol.mts'
import { digest, json, newRun, save } from './local.mts'

const run = newRun('fixture-handoff')
const repo = join(run, 'fixture-repo')
const bundle = join(run, 'bundle')
const hooks = join(run, 'empty-hooks')
for (const dir of [repo, bundle, hooks]) mkdirSync(dir)
const git = (...args: string[]) => execFileSync('git', [
  '-C', repo, '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false',
  '-c', 'user.name=DotCode Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'core.hooksPath=' + hooks, ...args
], { windowsHide: true, timeout: 10000, stdio: 'pipe' })

git('init', '-b', 'main')
save(join(repo, 'draft.txt'), 'baseline\n')
git('add', '--', 'draft.txt')
git('commit', '-m', 'fixture baseline')
save(join(repo, 'staged.txt'), 'staged fixture\n')
git('add', '--', 'staged.txt')
save(join(repo, 'untracked.txt'), 'untracked fixture\n')
const { appendFileSync } = await import('node:fs')
appendFileSync(join(repo, 'draft.txt'), 'unstaged fixture\n', 'utf8')

const status = git('status', '--porcelain=v1', '-z', '--untracked-files=all').toString('utf8')
const rows = status.split('\0').filter(Boolean).map(line => ({
  index: line[0], worktree: line[1], path: line.slice(3)
}))
const snapshot = {
  branch: git('branch', '--show-current').toString().trim(),
  head: git('rev-parse', 'HEAD').toString().trim(),
  entries: rows
}
check(rows.length === 3, 'expected only the three fixture changes')
check(rows.some(x => x.path === 'staged.txt' && x.index === 'A'), 'staged state missing')
check(rows.some(x => x.path === 'draft.txt' && x.worktree === 'M'), 'unstaged state missing')
check(rows.some(x => x.path === 'untracked.txt' && x.index === '?' && x.worktree === '?'), 'untracked state missing')
save(join(bundle, 'git-snapshot.json'), snapshot)
save(join(bundle, 'context.json'), {
  kind: 'synthetic-fixture', realHistoryVerified: false,
  goal: 'Verify local Git state survives a handoff package.',
  evidence: 'Changes deliberately generated in a disposable local repository.',
  next: 'Use an explicitly authorized read-only history source for real validation.'
})
const names = ['context.json', 'git-snapshot.json'] as const
const sha256 = Object.fromEntries(names.map(name => [name, digest(readFileSync(join(bundle, name)))]))
save(join(bundle, 'manifest.json'), { schema: 'dotcode.phase0.fixture.v1', source: 'synthetic-fixture', sha256 })
const manifest = json(join(bundle, 'manifest.json')) as {sha256:Record<string,string>}
const agrees = (name: typeof names[number], bytes: Buffer) => digest(bytes) === manifest.sha256[name]
for (const name of names) check(agrees(name, readFileSync(join(bundle,name))), 'digest mismatch: ' + name)
check(!agrees('context.json', Buffer.from('modified')), 'digest failed to detect alteration')
check(git('status', '--porcelain=v1', '-z', '--untracked-files=all').toString('utf8') === status, 'capture changed the fixture worktree')
console.log('PASS: local fixture staged + unstaged + untracked, bundle digests and alteration detection; real history not tested.')
