export interface CodexThread {
  id: string
  name: string | null
  workspace: string | null
  /** Unix seconds */
  updatedAt: number | null
}

export interface CodexPage {
  threads: CodexThread[]
  nextCursor: string | null
}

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

export type Role = 'user' | 'dot'

export interface Message {
  id: string
  seq: number
  role: Role
  text: string
  createdAt: string
  read: boolean
  answered: boolean
}

export interface ConversationSummary {
  id: string
  title: string
  codexThreadId: string | null
  codexThreadName: string | null
  workspace: string | null
  createdAt: string
  updatedAt: string
  lastDotSeq: number
  pending: number
  preview: string
  legacy: boolean
}

export interface Conversation extends ConversationSummary {
  messages: Message[]
  instruction: string
  context: HandoffContext | null
}

export interface TaskRow { id: string; goal: string }

export interface TaskDetail {
  taskId: string
  revision: number
  goal: string
  next: string
  repository: string
  git: { branch: string | null; head: string }
  writtenAt: string
  continuation: string
}

export interface NewTask { id: string; repo: string; goal: string; next: string }
