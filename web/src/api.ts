import type {
  CodexPage, Conversation, ConversationSummary, HandoffContext, Message, NewTask, TaskDetail, TaskRow,
} from './types'
import { mockApi } from './mock'

export interface Api {
  codexPage(cursor: string | null): Promise<CodexPage>
  openInCodex(id: string): Promise<void>
  openLocalDot(): Promise<void>
  conversations(): Promise<ConversationSummary[]>
  conversation(id: string): Promise<Conversation>
  startConversation(source: string | null, title: string | null): Promise<ConversationSummary>
  refreshContext(conversation: string): Promise<HandoffContext>
  send(conversation: string, text: string): Promise<Message>
  tasks(): Promise<TaskRow[]>
  task(id: string): Promise<TaskDetail>
  createTask(task: NewTask): Promise<void>
}

export class ApiError extends Error {}

let sessionKey: Promise<string> | null = null
function key() {
  sessionKey ??= fetch('/api/desktop', { cache: 'no-store', redirect: 'error' })
    .then(r => { if (!r.ok) throw new ApiError('没有连上本机 DotCode。请确认 DotCode 仍在运行。'); return r.json() })
    .then((v: { requestKey: string }) => v.requestKey)
    .catch(e => { sessionKey = null; throw e })
  return sessionKey
}

async function read<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: 'no-store', redirect: 'error' })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(body.error || '读取本机数据失败。')
  return body as T
}

async function post<T>(path: string, payload: unknown): Promise<T> {
  const r = await fetch(path, {
    method: 'POST', cache: 'no-store', redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-DotCode-Session': await key() },
    body: JSON.stringify(payload),
  })
  const body = await r.json().catch(() => ({}))
  if (r.status === 403) sessionKey = null
  if (!r.ok) throw new ApiError(body.error || '操作没有完成。')
  return body as T
}

const realApi: Api = {
  codexPage: cursor => post('/api/codex/catalog', { cursor }),
  openInCodex: async id => { await post('/api/codex/open', { id }) },
  openLocalDot: async () => { await post('/api/dot/open', {}) },
  conversations: () => read('/api/dot/conversations'),
  conversation: id => read('/api/dot/conversation?id=' + encodeURIComponent(id)),
  startConversation: (source, title) => post('/api/dot/conversations', { source, title }),
  refreshContext: conversation => post('/api/dot/context', { conversation }),
  send: (conversation, text) => post('/api/dot/messages', { conversation, text }),
  tasks: () => read('/api/tasks'),
  task: id => read('/api/task?id=' + encodeURIComponent(id)),
  createTask: async task => { await post('/api/desktop/task', task) },
}

const params = new URLSearchParams(location.search)
export const isDualPane = params.get('shell') === 'dual'
export const api: Api = params.get('mock') === '1' || import.meta.env.VITE_MOCK === '1' ? mockApi : realApi
