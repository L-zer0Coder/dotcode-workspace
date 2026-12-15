import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { root } from '../phase-0/local.mts'
import { record } from '../phase-0/protocol.mts'
import { resumeLine, taskId, taskText, writeCheckpoint } from '../phase-2/task.mts'
import { desktopCatalog, openDesktopDot, openDesktopThread, workspaceThreads } from './codex-bridge.mts'
import { desktopKey } from './desktop-key.mts'
import {
  createConversation,
  getConversation,
  listConversations,
  saveConversationContext,
  sendUserMessage,
} from './dot-conversations.mts'
import { entryId, recent, submit } from './dot-inbox.mts'
import { captureHandoffContext } from './handoff-context.mts'

const host = '127.0.0.1'
const port = Number(process.env.DOTCODE_PORT ?? 17316)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid board port')
const local = host + ':' + port

const distDir = join(root, 'web', 'dist')
const mimeByExt: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function ensureWebDist() {
  if (existsSync(join(distDir, 'index.html'))) return
  const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
  if (!existsSync(viteBin)) throw new Error('missing web/dist and vite')
  execFileSync(process.execPath, [viteBin, 'build', '--config', join(root, 'web', 'vite.config.ts')], {
    cwd: root, stdio: 'pipe', timeout: 60_000, windowsHide: true,
  })
}

function buildAssetWhitelist() {
  const map = new Map<string, { file: string; type: string }>()
  if (!existsSync(distDir)) return map
  const rootStat = lstatSync(distDir)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return map

  const walk = (dir: string, urlPrefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || !/^[\w.-]+$/.test(entry.name)) continue
      const full = join(dir, entry.name)
      const route = urlPrefix + '/' + entry.name
      if (entry.isDirectory()) {
        walk(full, route)
      } else if (entry.isFile()) {
        const mime = mimeByExt[extname(entry.name).toLowerCase()]
        if (mime) map.set(route, { file: full, type: mime })
      }
    }
  }
  walk(distDir, '')
  const indexAsset = map.get('/index.html')
  if (indexAsset) {
    map.set('/', indexAsset)
    map.set('/dot', indexAsset)
    map.set('/tasks', indexAsset)
  }
  return map
}

ensureWebDist()
let assets = buildAssetWhitelist()
const key = desktopKey()
const requestKey = randomBytes(32).toString('hex')
let codexConnecting = false
interface VisibleThread { id: string; name: string | null; workspace: string | null; updatedAt: number | null }
const visibleThreads = new Map<string, VisibleThread>()

function resolveAsset(pathname: string) {
  let hit = assets.get(pathname)
  if (!hit) {
    assets = buildAssetWhitelist()
    hit = assets.get(pathname)
  }
  return hit
}

function isAllowedPageQuery(pathname: string, params: URLSearchParams) {
  if (params.size === 0) return true
  if (pathname !== '/' && pathname !== '/dot' && pathname !== '/tasks') return false
  for (const [k, v] of params) {
    if (k === 'shell' && v === 'dual') continue
    if (k === 'mock' && v === '1') continue
    if (k === 'source' && entryId(v)) continue
    return false
  }
  return true
}

function task(...args: string[]) {
  return JSON.parse(
    execFileSync(process.execPath, [join(root, 'scripts/phase-2/task.mts'), ...args], {
      cwd: root, encoding: 'utf8', maxBuffer: 1_048_576, timeout: 4000, stdio: 'pipe', windowsHide: true,
    }),
  )
}

const postRoutes = new Set([
  '/api/dot/inbox',
  '/api/dot/conversations',
  '/api/dot/messages',
  '/api/dot/context',
  '/api/dot/open',
  '/api/codex/open',
  '/api/codex/catalog',
  '/api/codex/threads',
  '/api/desktop/task',
])

const codexRoutes = new Set(['/api/codex/open', '/api/codex/catalog', '/api/codex/threads'])

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  )
  const reply = (status: number, contentType: string, value: Buffer | string) => {
    res.writeHead(status, { 'Content-Type': contentType })
    res.end(value)
  }
  const type = 'application/json; charset=utf-8'

  if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.headers.host !== local)
    return reply(403, type, '{"error":"local only"}')

  let url: URL
  try {
    url = new URL(req.url, 'http://' + local)
    if (url.origin !== 'http://' + local) return reply(400, type, '{"error":"invalid route"}')
  } catch {
    return reply(400, type, '{"error":"invalid route"}')
  }

  const landing =
    req.method === 'GET' &&
    (url.pathname === '/' || url.pathname === '/dot' || url.pathname === '/tasks') &&
    isAllowedPageQuery(url.pathname, url.searchParams)

  if (
    !landing &&
    (req.headers['sec-fetch-site'] === 'cross-site' ||
      (req.headers.origin !== undefined && req.headers.origin !== 'http://' + local))
  ) {
    return reply(403, type, '{"error":"local only"}')
  }

  if (req.method === 'POST' && !url.search && postRoutes.has(url.pathname)) {
    if (
      req.headers.origin !== 'http://' + local ||
      req.headers['x-dotcode-session'] !== requestKey ||
      req.headers['content-type'] !== 'application/json'
    ) {
      return reply(403, type, '{"error":"请从本地工作台发起连接。"}')
    }
    const usesCodexLock = codexRoutes.has(url.pathname)
    if (usesCodexLock) {
      if (codexConnecting) return reply(409, type, '{"error":"已有一次读取在进行，请稍等。"}')
      codexConnecting = true
    }
    try {
      const maxBytes = url.pathname === '/api/dot/messages' ? 32_768 : url.pathname === '/api/dot/inbox' ? 16_384 : 4096
      const chunks: Buffer[] = []
      let size = 0
      for await (const part of req) {
        const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part)
        size += bytes.length
        if (size > maxBytes) return reply(413, type, '{"error":"请求太长。"}')
        chunks.push(bytes)
      }
      const body = record(JSON.parse(Buffer.concat(chunks).toString('utf8')))

      if (url.pathname === '/api/dot/conversations') {
        if (Object.keys(body).length !== 2 || !Object.hasOwn(body, 'source') || !Object.hasOwn(body, 'title'))
          return reply(400, type, '{"error":"新建对话请求格式不正确。"}')
        if (body.source !== null && (typeof body.source !== 'string' || !visibleThreads.has(body.source)))
          return reply(400, type, '{"error":"请先在会话列表中加载并选择会话。"}')
        let initialContext = null
        if (typeof body.source === 'string') {
          const thread = visibleThreads.get(body.source)!
          initialContext = captureHandoffContext({
            workspace: thread.workspace,
            codexThreadId: thread.id,
            codexThreadName: thread.name || null,
            codexUpdatedAt: thread.updatedAt,
          })
        }
        return reply(201, type, JSON.stringify(createConversation(body.source, body.title, undefined, initialContext)))
      }

      if (url.pathname === '/api/dot/context') {
        if (Object.keys(body).length !== 1 || typeof body.conversation !== 'string' || !entryId(body.conversation))
          return reply(400, type, '{"error":"对话编号无效。"}')
        const current = getConversation(body.conversation)
        const thread = current.codexThreadId ? visibleThreads.get(current.codexThreadId) : undefined
        const workspace = current.context?.workspace ?? thread?.workspace ?? null
        const updated = captureHandoffContext({
          workspace,
          codexThreadId: current.codexThreadId,
          codexThreadName: current.codexThreadName ?? thread?.name ?? null,
          codexUpdatedAt: current.context?.codexUpdatedAt ?? thread?.updatedAt ?? null,
        })
        return reply(200, type, JSON.stringify(saveConversationContext(body.conversation, updated)))
      }

      if (url.pathname === '/api/dot/messages') {
        if (Object.keys(body).length !== 2 || typeof body.conversation !== 'string' || !Object.hasOwn(body, 'text'))
          return reply(400, type, '{"error":"消息格式不正确。"}')
        return reply(201, type, JSON.stringify(sendUserMessage(body.conversation, body.text)))
      }

      if (url.pathname === '/api/dot/open') {
        if (Object.keys(body).length !== 0)
          return reply(400, type, '{"error":"请求格式不正确。"}')
        try {
          await openDesktopDot()
          return reply(200, type, '{"opened":true}')
        } catch (e) {
          const msg = e instanceof Error && /^[\u3400-\u9fff]/u.test(e.message)
            ? e.message
            : 'Windows 未能唤起本机 ChatGPT 桌面版。请确认已安装并登录 ChatGPT 桌面客户端。'
          return reply(502, type, JSON.stringify({ error: msg }))
        }
      }

      if (url.pathname === '/api/dot/inbox') {
        if (Object.keys(body).length !== 2 || !Object.hasOwn(body, 'text') || !Object.hasOwn(body, 'source'))
          return reply(400, type, '{"error":"交接请求格式不正确。"}')
        if (body.source !== null && (typeof body.source !== 'string' || !visibleThreads.has(body.source)))
          return reply(400, type, '{"error":"请返回项目列表，重新选择会话。"}')
        return reply(201, type, JSON.stringify(submit(body.text, body.source)))
      }

      if (url.pathname === '/api/desktop/task') {
        try {
          const id = taskId(body.id), repo = taskText(body.repo, 1024)
          const result = writeCheckpoint(id, repo, taskText(body.goal, 240), taskText(body.next, 240), null)
          return reply(201, type, JSON.stringify(result))
        } catch {
          return reply(400, type, '{"error":"任务未保存。请检查任务 ID 是否已存在、目录是否为 Git 根目录，以及输入格式。"}')
        }
      }

      if (url.pathname === '/api/codex/catalog') {
        if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'cursor'))
          return reply(400, type, '{"error":"无法读取 Codex 会话。"}')
        const catalog = await desktopCatalog(body.cursor)
        if (body.cursor === null) visibleThreads.clear()
        for (const thread of catalog.threads) {
          if (visibleThreads.size >= 10_000) break
          visibleThreads.set(thread.id, {
            id: thread.id,
            name: thread.name || null,
            workspace: thread.workspace ?? null,
            updatedAt: thread.updatedAt ?? null,
          })
        }
        return reply(200, type, JSON.stringify(catalog))
      }

      if (url.pathname === '/api/codex/open') {
        if (Object.keys(body).length !== 1 || typeof body.id !== 'string' || !visibleThreads.has(body.id))
          return reply(403, type, '{"error":"请刷新对话列表再试。"}')
        try {
          await openDesktopThread(body.id)
          return reply(200, type, '{"opened":true}')
        } catch {
          return reply(502, type, '{"error":"Windows 未能打开 Codex。请检查桌面版是否已安装。"}')
        }
      }

      if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'repo'))
        return reply(400, type, '{"error":"请选择一个仓库。"}')
      const result = await workspaceThreads(body.repo)
      return reply(200, type, JSON.stringify(result))
    } catch (error) {
      const safe =
        error instanceof Error && /^[\u3400-\u9fff]/u.test(error.message)
          ? error.message
          : '连接未完成。请检查本机 Codex 版本、授权目录与登录账号。'
      return reply(400, type, JSON.stringify({ error: safe }))
    } finally {
      if (usesCodexLock) codexConnecting = false
    }
  }

  if (req.method !== 'GET') return reply(405, type, '{"error":"read only"}')

  try {
    if (url.pathname === '/api/dot/conversations' && !url.search)
      return reply(200, type, JSON.stringify(listConversations()))
    if (url.pathname === '/api/dot/conversation' && url.searchParams.size === 1 && url.searchParams.has('id'))
      return reply(200, type, JSON.stringify(getConversation(url.searchParams.get('id') ?? '')))
    if (url.pathname === '/api/dot/inbox' && !url.search)
      return reply(200, type, JSON.stringify(recent()))
    if (url.pathname === '/api/desktop' && !url.search)
      return reply(200, type, JSON.stringify({ app: 'dotcode', key, requestKey }))
    if (url.pathname === '/api/tasks' && !url.search)
      return reply(200, type, JSON.stringify(task('list')))
    if (url.pathname === '/api/task' && url.searchParams.size === 1 && url.searchParams.has('id')) {
      const id = taskId(url.searchParams.get('id'))
      const model = record(task('show', '--id', id))
      return reply(200, type, JSON.stringify({ ...model, continuation: resumeLine(id) }))
    }

    const asset = resolveAsset(url.pathname)
    if (asset && isAllowedPageQuery(url.pathname, url.searchParams))
      return reply(200, asset.type, readFileSync(asset.file))

    return reply(404, type, '{"error":"not found"}')
  } catch (error) {
    const safe =
      error instanceof Error && /^[\u3400-\u9fff]/u.test(error.message)
        ? error.message
        : 'local checkpoint unavailable'
    return reply(400, type, JSON.stringify({ error: safe }))
  }
})

server.listen(port, host, () => console.log('DotCode: http://' + local + '/'))
