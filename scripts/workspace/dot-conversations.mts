import { randomUUID } from 'node:crypto'
import {
  closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root } from '../phase-0/local.mts'
import { entryId, fetchEntry as fetchLegacy, inboxRoot as legacyInboxRoot, recent as recentLegacy } from './dot-inbox.mts'
import type { HandoffContext } from './handoff-context.mts'

export const conversationsRoot = join(root, '.dotcode', 'dot-conversations-v2')
export const USER_LIMIT = 4000
export const DOT_LIMIT = 20000

const seqFile = /^([0-9]{6})\.json$/
const legacyPrefix = 'legacy-'

export type Role = 'user' | 'dot'

interface MetaRecord {
  schema: 'dotcode.conversation.v2'
  id: string
  title: string
  codexThreadId: string | null
  codexThreadName: string | null
  createdAt: string
}

interface StoredMessage {
  schema: 'dotcode.message.v2'
  id: string
  conversationId: string
  seq: number
  role: Role
  text: string
  createdAt: string
}

export interface ConversationMessage {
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

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[]
  instruction: string
  context: HandoffContext | null
}

export function instructionFor(id: string) {
  if (!entryId(id)) throw new Error('对话编号无效。')
  return `请使用 $dotcode-dot-conversation 处理 DotCode 对话 ${id} 的待处理消息，用当前 Dot 对话完成后写回，不要启动 Work 或 Codex。`
}

function cleanText(v: unknown, max: number) {
  if (typeof v !== 'string') throw new Error('请填写有效消息，并检查字数。')
  const normalized = v.replace(/\r\n/g, '\n').trim()
  if (!normalized || normalized.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized))
    throw new Error(`请填写有效消息，字数不超过 ${max} 字。`)
  return normalized
}

function cleanTitle(v: unknown) {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') throw new Error('对话标题格式无效。')
  const single = v.replace(/[\r\n\t]+/g, ' ').trim()
  if (!single) return null
  if (single.length > 200 || /[\u0000-\u001f\u007f]/.test(single)) throw new Error('对话标题格式无效。')
  return single
}

function shorten(text: string, max: number) {
  const first = (text.split('\n').find(line => line.trim()) ?? text).trim()
  return first.length > max ? first.slice(0, max) + '…' : first
}

function assertSafeDir(dir: string) {
  const s = lstatSync(dir)
  if (!s.isDirectory() || s.isSymbolicLink()) throw new Error('对话存储目录不安全。')
}

function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true })
  assertSafeDir(dir)
}

function writeExclusive(file: string, data: object) {
  const lock = file + '.lock'
  const fd = openSync(lock, 'wx')
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    try {
      lstatSync(file)
      throw new Error('此记录已经存在。')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    writeFileSync(temporary, JSON.stringify(data) + '\n', { encoding: 'utf8', flag: 'wx' })
    renameSync(temporary, file)
  } finally {
    closeSync(fd)
    for (const name of [temporary, lock]) {
      try { unlinkSync(name) } catch {}
    }
  }
}

function writeAtomicReplace(file: string, data: object) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temporary, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' })
    renameSync(temporary, file)
  } finally {
    try { unlinkSync(temporary) } catch {}
  }
}

function conversationDir(base: string, id: string) {
  if (!entryId(id)) throw new Error('对话编号无效。')
  return join(base, id)
}

function readMeta(base: string, id: string): MetaRecord {
  const dir = conversationDir(base, id)
  assertSafeDir(dir)
  const metaPath = join(dir, 'meta.json')
  const stat = lstatSync(metaPath)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16_384) throw new Error('对话元数据无效。')
  const raw = JSON.parse(readFileSync(metaPath, 'utf8')) as MetaRecord
  if (raw.schema !== 'dotcode.conversation.v2' || raw.id !== id || typeof raw.title !== 'string' ||
    (raw.codexThreadId !== null && !entryId(raw.codexThreadId)))
    throw new Error('对话记录不匹配。')
  return raw
}

function readContext(dir: string): HandoffContext | null {
  const file = join(dir, 'context.json')
  try {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65_536) return null
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as HandoffContext
    if (parsed.schema !== 'dotcode.handoff-context.v1') return null
    return parsed
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    return null
  }
}

function readStoredMessages(dir: string, id: string): StoredMessage[] {
  const msgDir = join(dir, 'messages')
  let files: string[]
  try {
    assertSafeDir(msgDir)
    files = readdirSync(msgDir)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  return files
    .filter(f => seqFile.test(f))
    .sort()
    .map(f => {
      const full = join(msgDir, f)
      const s = lstatSync(full)
      if (!s.isFile() || s.isSymbolicLink() || s.size > 131_072) throw new Error('消息记录不安全。')
      const expectedSeq = Number(seqFile.exec(f)?.[1])
      const m = JSON.parse(readFileSync(full, 'utf8')) as StoredMessage
      if (m.schema !== 'dotcode.message.v2' || m.conversationId !== id || m.seq !== expectedSeq ||
        (m.role !== 'user' && m.role !== 'dot') || !entryId(m.id))
        throw new Error('消息记录损坏。')
      const limit = m.role === 'dot' ? DOT_LIMIT : USER_LIMIT
      return { ...m, text: cleanText(m.text, limit) }
    })
}

function readMarks(dir: string): Set<number> {
  const readDir = join(dir, 'read')
  let files: string[]
  try {
    assertSafeDir(readDir)
    files = readdirSync(readDir)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
    throw e
  }
  const out = new Set<number>()
  for (const f of files) {
    const match = seqFile.exec(f)
    if (match) out.add(Number(match[1]))
  }
  return out
}

function assemble(
  meta: MetaRecord,
  stored: StoredMessage[],
  marks: Set<number>,
  context: HandoffContext | null,
): ConversationDetail {
  let lastDotSeq = 0
  for (const m of stored) if (m.role === 'dot' && m.seq > lastDotSeq) lastDotSeq = m.seq
  const messages: ConversationMessage[] = stored.map(m => {
    const answered = m.role === 'dot' || m.seq < lastDotSeq
    const read = answered || marks.has(m.seq)
    return { id: m.id, seq: m.seq, role: m.role, text: m.text, createdAt: m.createdAt, read, answered }
  })
  const firstUser = messages.find(m => m.role === 'user')
  const title = meta.title === '新对话' && !meta.codexThreadId && firstUser
    ? shorten(firstUser.text, 36)
    : meta.title
  const last = messages.at(-1)
  const pending = messages.filter(m => m.role === 'user' && !m.answered).length
  return {
    id: meta.id,
    title,
    codexThreadId: meta.codexThreadId,
    codexThreadName: meta.codexThreadName,
    workspace: context?.workspace ?? null,
    createdAt: meta.createdAt,
    updatedAt: last?.createdAt ?? meta.createdAt,
    lastDotSeq,
    pending,
    preview: last ? shorten(last.text, 80) : '',
    legacy: false,
    messages,
    instruction: instructionFor(meta.id),
    context,
  }
}

function summaryOf(detail: ConversationDetail): ConversationSummary {
  const { messages: _m, instruction: _i, context: _c, ...summary } = detail
  return summary
}

function legacyDetail(rawId: string, legacyBase: string): ConversationDetail {
  const entry = fetchLegacy(rawId, legacyBase)
  const answered = entry.reply !== null
  const messages: ConversationMessage[] = [
    {
      id: entry.id + '-user',
      seq: 1,
      role: 'user',
      text: entry.text,
      createdAt: entry.createdAt,
      read: answered,
      answered,
    },
  ]
  if (entry.reply) {
    messages.push({
      id: entry.id + '-dot',
      seq: 2,
      role: 'dot',
      text: entry.reply.text,
      createdAt: entry.reply.repliedAt,
      read: true,
      answered: true,
    })
  }
  const lastText = entry.reply?.text ?? entry.text
  return {
    id: legacyPrefix + entry.id,
    title: shorten(entry.text, 36),
    codexThreadId: entry.threadId,
    codexThreadName: null,
    workspace: null,
    createdAt: entry.createdAt,
    updatedAt: entry.reply?.repliedAt ?? entry.createdAt,
    lastDotSeq: entry.reply ? 2 : 0,
    pending: entry.reply ? 0 : 1,
    preview: shorten(lastText, 80),
    legacy: true,
    messages,
    instruction: '',
    context: null,
  }
}

function listV2Ids(base: string): string[] {
  let entries: string[]
  try {
    assertSafeDir(base)
    entries = readdirSync(base)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  return entries.filter(entryId)
}

export function listConversations(base = conversationsRoot, legacyBase = legacyInboxRoot): ConversationSummary[] {
  const v2 = listV2Ids(base).map(id => {
    const dir = conversationDir(base, id)
    return summaryOf(assemble(readMeta(base, id), readStoredMessages(dir, id), readMarks(dir), readContext(dir)))
  })
  const v1 = recentLegacy(legacyBase).map(entry => summaryOf(legacyDetail(entry.id, legacyBase)))
  return [...v2, ...v1]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 60)
}

export function getConversation(id: string, base = conversationsRoot, legacyBase = legacyInboxRoot): ConversationDetail {
  if (typeof id === 'string' && id.startsWith(legacyPrefix)) {
    const raw = id.slice(legacyPrefix.length)
    if (!entryId(raw)) throw new Error('对话编号无效。')
    return legacyDetail(raw, legacyBase)
  }
  const dir = conversationDir(base, id)
  return assemble(readMeta(base, id), readStoredMessages(dir, id), readMarks(dir), readContext(dir))
}

export function saveConversationContext(id: string, context: HandoffContext, base = conversationsRoot): HandoffContext {
  readMeta(base, id)
  const dir = conversationDir(base, id)
  writeAtomicReplace(join(dir, 'context.json'), context)
  return context
}

export function createConversation(
  source: unknown,
  titleInput: unknown,
  base = conversationsRoot,
  initialContext: HandoffContext | null = null,
): ConversationSummary {
  if (source !== null && !entryId(source)) throw new Error('会话编号无效。')
  const cleanedTitle = cleanTitle(titleInput)
  ensureDir(base)
  if (source !== null) {
    for (const existingId of listV2Ids(base)) {
      const meta = readMeta(base, existingId)
      if (meta.codexThreadId === source) {
        const dir = conversationDir(base, existingId)
        const ctx = initialContext ? saveConversationContext(existingId, initialContext, base) : readContext(dir)
        return summaryOf(assemble(meta, readStoredMessages(dir, existingId), readMarks(dir), ctx))
      }
    }
  }
  const id = randomUUID()
  const dir = conversationDir(base, id)
  ensureDir(dir)
  ensureDir(join(dir, 'messages'))
  const meta: MetaRecord = {
    schema: 'dotcode.conversation.v2',
    id,
    title: cleanedTitle ?? (source ? 'Codex 交接对话' : '新对话'),
    codexThreadId: source,
    codexThreadName: source ? cleanedTitle : null,
    createdAt: new Date().toISOString(),
  }
  writeExclusive(join(dir, 'meta.json'), meta)
  if (initialContext) writeAtomicReplace(join(dir, 'context.json'), initialContext)
  return summaryOf(assemble(meta, [], new Set(), initialContext))
}

function appendMessage(id: string, role: Role, rawText: unknown, base = conversationsRoot): ConversationMessage {
  const limit = role === 'dot' ? DOT_LIMIT : USER_LIMIT
  const text = cleanText(rawText, limit)
  readMeta(base, id)
  const dir = conversationDir(base, id)
  const msgDir = join(dir, 'messages')
  ensureDir(msgDir)

  for (let attempt = 0; attempt < 8; attempt++) {
    const existing = readStoredMessages(dir, id)
    const seq = (existing.at(-1)?.seq ?? 0) + 1
    if (seq > 999_999) throw new Error('单个对话的消息数量已达上限。')
    const file = join(msgDir, String(seq).padStart(6, '0') + '.json')
    const record: StoredMessage = {
      schema: 'dotcode.message.v2',
      id: randomUUID(),
      conversationId: id,
      seq,
      role,
      text,
      createdAt: new Date().toISOString(),
    }
    try {
      writeExclusive(file, record)
      return {
        id: record.id,
        seq,
        role,
        text,
        createdAt: record.createdAt,
        read: role === 'dot',
        answered: role === 'dot',
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'EEXIST' || (e instanceof Error && e.message === '此记录已经存在。')) continue
      throw e
    }
  }
  throw new Error('写入冲突，请重试。')
}

export function sendUserMessage(id: string, text: unknown, base = conversationsRoot): ConversationMessage {
  if (typeof id !== 'string' || !entryId(id)) throw new Error('对话编号无效。')
  return appendMessage(id, 'user', text, base)
}

export function readPendingForDot(id: string, base = conversationsRoot) {
  if (!entryId(id)) throw new Error('对话编号无效。')
  const meta = readMeta(base, id)
  const dir = conversationDir(base, id)
  const stored = readStoredMessages(dir, id)
  const handoffContext = readContext(dir)
  let lastDotSeq = 0
  for (const m of stored) if (m.role === 'dot' && m.seq > lastDotSeq) lastDotSeq = m.seq

  const pending = stored.filter(m => m.role === 'user' && m.seq > lastDotSeq)
  if (pending.length > 0) {
    const readDir = join(dir, 'read')
    ensureDir(readDir)
    for (const m of pending) {
      const markFile = join(readDir, String(m.seq).padStart(6, '0') + '.json')
      try {
        writeExclusive(markFile, { seq: m.seq, messageId: m.id, readAt: new Date().toISOString() })
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code !== 'EEXIST' && !(e instanceof Error && e.message === '此记录已经存在。')) throw e
      }
    }
  }
  const history = stored.filter(m => m.seq <= lastDotSeq).slice(-12).map(m => ({
    seq: m.seq, role: m.role, text: m.text, createdAt: m.createdAt,
  }))
  return {
    conversationId: meta.id,
    title: meta.title,
    codexThreadId: meta.codexThreadId,
    codexThreadName: meta.codexThreadName,
    handoffContext,
    pendingMessages: pending.map(m => ({ seq: m.seq, id: m.id, text: m.text, createdAt: m.createdAt })),
    recentHistory: history,
  }
}

export function replyFromDot(id: string, text: unknown, base = conversationsRoot): ConversationMessage {
  if (!entryId(id)) throw new Error('对话编号无效。')
  return appendMessage(id, 'dot', text, base)
}

async function readStdin() {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > 131_072) throw new Error('输入内容过长。')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , action, id, arg] = process.argv
  void (async () => {
    try {
      if (action === 'pending' && id && arg === undefined) {
        console.log(JSON.stringify(readPendingForDot(id), null, 2))
      } else if (action === 'show' && id && arg === undefined) {
        console.log(JSON.stringify(getConversation(id), null, 2))
      } else if (action === 'reply' && id && arg === '--stdin' && process.argv.length === 5) {
        console.log(JSON.stringify(replyFromDot(id, await readStdin())))
      } else if (action === 'reply' && id && arg !== undefined && arg !== '--stdin' && process.argv.length === 5) {
        console.log(JSON.stringify(replyFromDot(id, arg)))
      } else {
        throw new Error('Usage: dot-conversations.mts pending <id> | show <id> | reply <id> <text> | reply <id> --stdin')
      }
    } catch (e) {
      console.error(e instanceof Error ? e.message : '本地对话操作失败')
      process.exitCode = 1
    }
  })()
}
