import type { Api } from './api'
import type { CodexThread, Conversation, HandoffContext, Message } from './types'

// Demo fixtures only: paths, thread IDs, commits and messages are fictional.
const now = Date.now() / 1000
const day = 86400
const threads: CodexThread[] = [
  { id: '0193a1f2-0000-7000-8000-000000000001', name: '修复登录后跳转回首页的问题', workspace: 'C:\\Projects\\DotCode', updatedAt: now - 1200 },
  { id: '0193a1f2-0000-7000-8000-000000000002', name: '给任务看板加检查点版本号', workspace: 'C:\\Projects\\DotCode', updatedAt: now - 5400 },
  { id: '0193a1f2-0000-7000-8000-000000000003', name: '整理 README 的安装步骤', workspace: 'C:\\Projects\\notes-site', updatedAt: now - day - 300 },
  { id: '0193a1f2-0000-7000-8000-000000000004', name: '迁移图片上传到对象存储', workspace: 'C:\\Projects\\photo-share', updatedAt: now - day * 3 },
  { id: '0193a1f2-0000-7000-8000-000000000005', name: null, workspace: null, updatedAt: now - day * 4 },
  { id: '0193a1f2-0000-7000-8000-000000000006', name: '把 CI 从 Travis 换到 GitHub Actions', workspace: 'C:\\Projects\\photo-share', updatedAt: now - day * 12 },
  { id: '0193a1f2-0000-7000-8000-000000000007', name: '首页加载慢，排查打包体积', workspace: 'C:\\Projects\\notes-site', updatedAt: now - day * 40 },
]

const iso = (s: number) => new Date(s * 1000).toISOString()
const msg = (seq: number, role: Message['role'], text: string, at: number, read = true, answered = true): Message =>
  ({ id: 'm' + seq, seq, role, text, createdAt: iso(at), read, answered })

const sampleCtx = (t: CodexThread): HandoffContext => ({
  schema: 'dotcode.handoff-context.v1',
  capturedAt: iso(now - 120),
  workspace: t.workspace,
  workspaceExists: Boolean(t.workspace),
  codexThreadId: t.id,
  codexThreadName: t.name,
  codexUpdatedAt: t.updatedAt,
  git: t.workspace ? {
    repoRoot: t.workspace,
    branch: 'fix/login-redirect',
    head: 'a81f140c2d9e7b31f2a4c8e90123456789abcdef',
    headShort: 'a81f140c2d',
    clean: false,
    staged: 1,
    unstaged: 2,
    untracked: 1,
    conflicts: 0,
    changedFiles: ['M src/auth/redirect.ts', 'M tests/redirect.test.ts', '?? docs/AUTH.md'],
    changedFilesTruncated: false,
    recentCommits: ['a81f140 feat: keep returnTo on login', 'b70c350 fix: sanitize redirect query', 'c20e641 chore: update tests'],
  } : null,
  gitNote: t.workspace ? null : '该会话没有记录本机工作目录。',
})

const conversations: Conversation[] = [
  {
    id: 'c-001', title: '修复登录后跳转回首页的问题', codexThreadId: threads[0]!.id, codexThreadName: threads[0]!.name,
    workspace: threads[0]!.workspace,
    createdAt: iso(now - 3000), updatedAt: iso(now - 400), lastDotSeq: 2, pending: 1, preview: '再顺便把 returnTo 参数做一下白名单校验', legacy: false,
    instruction: '请使用 $dotcode-dot-conversation 处理 DotCode 对话 c-001 的待处理消息，用当前 Dot 对话完成后写回，不要启动 Work 或 Codex。',
    context: sampleCtx(threads[0]!),
    messages: [
      msg(1, 'user', '从这个 Codex 会话的未完成事项继续，先核对一下当前分支的状态。', now - 3000),
      msg(2, 'dot', [
        '已核对 `fix/login-redirect` 分支，HEAD 为 `a81f140`。',
        '',
        '**Codex 会话里还剩 3 项未完成：**',
        '1. 登录成功后读取 `returnTo` 并跳转',
        '2. 给跳转逻辑补单元测试',
        '3. 更新 `docs/AUTH.md`',
        '',
        '第 1 项我已经改好：',
        '```ts',
        'const target = params.get(\'returnTo\') ?? \'/\'',
        'navigate(target, { replace: true })',
        '```',
        '`npm test` 全部通过（42 项）。接下来做第 2 项吗？',
      ].join('\n'), now - 2400),
      msg(3, 'user', '可以。再顺便把 returnTo 参数做一下白名单校验，只允许站内路径。', now - 400, true, false),
    ],
  },
  {
    id: 'c-002', title: '整理 README 的安装步骤', codexThreadId: threads[2]!.id, codexThreadName: threads[2]!.name,
    workspace: threads[2]!.workspace,
    createdAt: iso(now - day - 100), updatedAt: iso(now - day + 600), lastDotSeq: 2, pending: 0, preview: '已把安装步骤改成 4 步，并补上 Windows 说明。', legacy: false,
    instruction: '请使用 $dotcode-dot-conversation 处理 DotCode 对话 c-002 的待处理消息，用当前 Dot 对话完成后写回，不要启动 Work 或 Codex。',
    context: sampleCtx(threads[2]!),
    messages: [
      msg(1, 'user', '把 README 的安装步骤精简一下，Windows 用户经常卡在 Node 版本。', now - day - 100),
      msg(2, 'dot', '已把安装步骤改成 4 步，并补上 Windows 说明：\n\n- 要求 Node.js 24.16+\n- 用 `npm.cmd` 代替 `npm`\n\n改动已提交为 `docs: simplify install steps`。', now - day + 600),
    ],
  },
]

const tasks = [
  { taskId: 'login-redirect', revision: 3, goal: '登录后跳回原页面', next: '补跳转逻辑的单元测试', repository: 'C:\\Projects\\DotCode', git: { branch: 'fix/login-redirect', head: 'a81f140c2d9e7b31' }, writtenAt: iso(now - 2400) },
  { taskId: 'readme-install', revision: 1, goal: '精简 README 安装步骤', next: '请用户在新电脑上照着走一遍', repository: 'C:\\Projects\\notes-site', git: { branch: 'main', head: 'b70c3500b1c2d3e4' }, writtenAt: iso(now - day) },
]

const wait = <T,>(v: T, ms = 180) => new Promise<T>(r => setTimeout(() => r(structuredClone(v)), ms))
const summary = ({ messages: _m, instruction: _i, context: _c, ...rest }: Conversation) => rest

export const mockApi: Api = {
  codexPage: () => wait({ threads, nextCursor: 'more' }, 300),
  openInCodex: () => wait(undefined),
  openLocalDot: () => wait(undefined),
  conversations: () => wait(conversations.map(summary)),
  conversation: id => {
    const c = conversations.find(v => v.id === id)
    return c ? wait(c) : Promise.reject(new Error('找不到这个对话。'))
  },
  startConversation: (source, title) => {
    const existing = conversations.find(c => source && c.codexThreadId === source)
    if (existing) return wait(summary(existing))
    const id = 'c-' + String(conversations.length + 1).padStart(3, '0')
    const t = threads.find(v => v.id === source)
    const c: Conversation = {
      id, title: title || '新对话', codexThreadId: source, codexThreadName: t?.name ?? null,
      workspace: t?.workspace ?? null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastDotSeq: 0, pending: 0, preview: '', legacy: false,
      instruction: `请使用 $dotcode-dot-conversation 处理 DotCode 对话 ${id} 的待处理消息，用当前 Dot 对话完成后写回，不要启动 Work 或 Codex。`,
      context: t ? sampleCtx(t) : null,
      messages: [],
    }
    conversations.unshift(c)
    return wait(summary(c))
  },
  refreshContext: id => {
    const c = conversations.find(v => v.id === id)
    if (!c?.context) return Promise.reject(new Error('没有关联项目目录。'))
    c.context = { ...c.context, capturedAt: new Date().toISOString() }
    return wait(c.context)
  },
  send: (id, text) => {
    const c = conversations.find(v => v.id === id)!
    const m = msg(c.messages.length + 1, 'user', text, Date.now() / 1000, false, false)
    c.messages.push(m); c.pending++; c.preview = text; c.updatedAt = m.createdAt
    return wait(m)
  },
  tasks: () => wait(tasks.map(t => ({ id: t.taskId, goal: t.goal }))),
  task: id => {
    const t = tasks.find(v => v.taskId === id)!
    return wait({ ...t, continuation: `继续 DotCode 任务 ${id}。先核对本机检查点；不要启动 Work 或 Codex。` })
  },
  createTask: () => wait(undefined),
}
