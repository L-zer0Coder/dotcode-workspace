import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const conflicts = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
const states = /^[ MTADRCU]{2}$/

// Porcelain v1 -z has alternating destination/source records for rename pairs.
// This parser requires --no-renames, deliberately rejects malformed input,
// and never returns or logs intrinsic path data.
export function summarizeStatus(bytes: Buffer) {
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (raw && !raw.endsWith('\0')) throw new Error('incomplete Git status')
  const rows = raw ? raw.slice(0, -1).split('\0') : []
  const counts = { staged: 0, unstaged: 0, untracked: 0, conflicts: 0 }
  for (const row of rows) {
    const xy = row.slice(0, 2)
    if (row[2] !== ' ' || row.length < 4) throw new Error('invalid Git status record')
    if (xy === '??') { counts.untracked++; continue }
    if (conflicts.has(xy)) { counts.conflicts++; continue }
    if (!states.test(xy) || xy === '  ' || /[RCU]/.test(xy)) throw new Error('unsupported Git status record')
    if (xy[0] !== ' ') counts.staged++
    if (xy[1] !== ' ') counts.unstaged++
  }
  return { ...counts, statusSha256: hash(bytes) }
}

export function gitSnapshot(path: string) {
  if (!isAbsolute(path)) throw new Error('expected explicitly authorized absolute Git root')
  const repo = realpathSync(path)
  // A foreign GIT_DIR/index/worktree override must not redirect an authorized read.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.toUpperCase().startsWith('GIT_')))
  const git = (...args: string[]) => execFileSync('git', [
    '--no-optional-locks', '-C', repo, '-c', 'core.fsmonitor=false', ...args
  ], { env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' },
    windowsHide: true, timeout: 15_000, stdio: 'pipe', maxBuffer: 8_388_608 })

  const topLevel = () => normalize(git('rev-parse', '--show-toplevel').toString('utf8').trim())
  if (topLevel() !== repo) throw new Error('path must be the repository root')
  const symbolicBranch = () => git('branch', '--show-current').toString('utf8').trim() || null
  const currentHead = () => git('rev-parse', '--verify', 'HEAD').toString('utf8').trim()
  const status = () => git('status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all')
  const head = currentHead()
  const branch = symbolicBranch()
  const first = status()
  if (head !== currentHead() || branch !== symbolicBranch() || !first.equals(status()))
    throw new Error('Git status moved while capturing; retry once stable')
  return { schema: 'dotcode.git-status.v1', head, branch, ...summarizeStatus(first) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: git-snapshot.mts <absolute-git-root>')
    console.log(JSON.stringify(gitSnapshot(process.argv[2]!)))
  } catch (err) {
    // Never print Git stderr, secret filenames, or nested system errors.
    const message = err instanceof Error && err.constructor === Error && !('code' in err) && !('status' in err)
      ? err.message : 'Git snapshot failed; check repository access and HEAD.'
    console.error(message)
    process.exitCode = 1
  }
}
