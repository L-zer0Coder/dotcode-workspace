import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, normalize } from 'node:path'

export interface GitContextSummary {
  repoRoot: string
  branch: string | null
  head: string
  headShort: string
  clean: boolean
  staged: number
  unstaged: number
  untracked: number
  conflicts: number
  changedFiles: string[]
  changedFilesTruncated: boolean
  recentCommits: string[]
}

export interface HandoffContext {
  schema: 'dotcode.handoff-context.v1'
  capturedAt: string
  workspace: string | null
  workspaceExists: boolean
  codexThreadId: string | null
  codexThreadName: string | null
  codexUpdatedAt: number | null
  git: GitContextSummary | null
  gitNote: string | null
}

const conflicts = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
const states = /^[ MTADRCU]{2}$/
const MAX_FILES = 30

function cleanGitEnv() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith('GIT_')),
  )
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' }
}

function runGit(cwd: string, args: string[]) {
  return execFileSync('git', ['--no-optional-locks', '-C', cwd, '-c', 'core.fsmonitor=false', ...args], {
    env: cleanGitEnv(),
    windowsHide: true,
    timeout: 10_000,
    stdio: 'pipe',
    maxBuffer: 4_194_304,
  })
}

export function captureHandoffContext(input: {
  workspace: string | null
  codexThreadId: string | null
  codexThreadName: string | null
  codexUpdatedAt: number | null
}): HandoffContext {
  const capturedAt = new Date().toISOString()
  const rawWorkspace = input.workspace && isAbsolute(input.workspace) ? normalize(input.workspace) : null
  if (!rawWorkspace) {
    return {
      schema: 'dotcode.handoff-context.v1',
      capturedAt,
      workspace: null,
      workspaceExists: false,
      codexThreadId: input.codexThreadId,
      codexThreadName: input.codexThreadName,
      codexUpdatedAt: input.codexUpdatedAt,
      git: null,
      gitNote: '该会话没有记录本机工作目录。',
    }
  }

  let resolvedWorkspace: string
  try {
    if (!existsSync(rawWorkspace)) throw new Error('missing')
    resolvedWorkspace = realpathSync(rawWorkspace)
    if (!lstatSync(resolvedWorkspace).isDirectory()) throw new Error('not-dir')
  } catch {
    return {
      schema: 'dotcode.handoff-context.v1',
      capturedAt,
      workspace: rawWorkspace,
      workspaceExists: false,
      codexThreadId: input.codexThreadId,
      codexThreadName: input.codexThreadName,
      codexUpdatedAt: input.codexUpdatedAt,
      git: null,
      gitNote: '本机工作目录当前不存在或无法访问。',
    }
  }

  try {
    const repoRoot = normalize(runGit(resolvedWorkspace, ['rev-parse', '--show-toplevel']).toString('utf8').trim())
    const branchRaw = runGit(repoRoot, ['branch', '--show-current']).toString('utf8').trim()
    const branch = branchRaw || null

    let head = ''
    let headShort = ''
    try {
      head = runGit(repoRoot, ['rev-parse', '--verify', 'HEAD']).toString('utf8').trim()
      headShort = head.slice(0, 10)
    } catch {
      head = '(无提交)'
      headShort = '(无提交)'
    }

    const statusBuf = runGit(repoRoot, ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'])
    const raw = new TextDecoder('utf-8', { fatal: false }).decode(statusBuf)
    const rows = raw ? raw.replace(/\0$/, '').split('\0').filter(Boolean) : []
    let staged = 0, unstaged = 0, untracked = 0, conflictCount = 0
    const changedFiles: string[] = []
    let changedFilesTruncated = false

    for (const row of rows) {
      if (row.length < 4 || row[2] !== ' ') continue
      const xy = row.slice(0, 2)
      const relPath = row.slice(3).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240)
      if (xy === '??') {
        untracked++
      } else if (conflicts.has(xy)) {
        conflictCount++
      } else if (states.test(xy)) {
        if (xy[0] !== ' ') staged++
        if (xy[1] !== ' ') unstaged++
      }
      if (changedFiles.length < MAX_FILES) changedFiles.push(`${xy.trim() || 'M'} ${relPath}`)
      else changedFilesTruncated = true
    }

    let recentCommits: string[] = []
    if (head !== '(无提交)') {
      try {
        recentCommits = runGit(repoRoot, ['log', '-n', '5', '--format=%h %s'])
          .toString('utf8')
          .split(/\r?\n/)
          .map(s => s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim())
          .filter(Boolean)
          .map(s => s.slice(0, 140))
      } catch {
        recentCommits = []
      }
    }

    return {
      schema: 'dotcode.handoff-context.v1',
      capturedAt,
      workspace: resolvedWorkspace,
      workspaceExists: true,
      codexThreadId: input.codexThreadId,
      codexThreadName: input.codexThreadName,
      codexUpdatedAt: input.codexUpdatedAt,
      git: {
        repoRoot,
        branch,
        head,
        headShort,
        clean: staged === 0 && unstaged === 0 && untracked === 0 && conflictCount === 0,
        staged,
        unstaged,
        untracked,
        conflicts: conflictCount,
        changedFiles,
        changedFilesTruncated,
        recentCommits,
      },
      gitNote: null,
    }
  } catch {
    return {
      schema: 'dotcode.handoff-context.v1',
      capturedAt,
      workspace: resolvedWorkspace,
      workspaceExists: true,
      codexThreadId: input.codexThreadId,
      codexThreadName: input.codexThreadName,
      codexUpdatedAt: input.codexUpdatedAt,
      git: null,
      gitNote: '该目录不是 Git 仓库（已保留目录路径）。',
    }
  }
}
