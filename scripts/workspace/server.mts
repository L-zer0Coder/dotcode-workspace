import { desktopKey } from './desktop-key.mts'
import { recent, submit } from './dot-inbox.mts'
import { randomBytes } from 'node:crypto'
import { desktopCatalog, openDesktopThread, workspaceThreads } from './codex-bridge.mts'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { record } from '../phase-0/protocol.mts'
import { root } from '../phase-0/local.mts'
import { resumeLine, taskId, taskText, writeCheckpoint } from '../phase-2/task.mts'

const host = '127.0.0.1'
const port = Number(process.env.DOTCODE_PORT ?? 17316)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid board port')
const local = host + ':' + port
const key = desktopKey()
const requestKey = randomBytes(32).toString('hex')
let connecting=false
const visibleThreads=new Set<string>()
const assets = new Map([
  ['/', ['home.html', 'text/html; charset=utf-8']],
  ['/home.css', ['home.css', 'text/css; charset=utf-8']],
  ['/dot', ['inbox.html', 'text/html; charset=utf-8']],
  ['/inbox.js', ['inbox.js', 'text/javascript; charset=utf-8']],
  ['/home.js', ['home.js', 'text/javascript; charset=utf-8']],
  ['/tasks', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/board.js', ['board.js', 'text/javascript; charset=utf-8']],
  ['/task-create.js', ['task-create.js', 'text/javascript; charset=utf-8']],
])

function task(...args: string[]) {
  return JSON.parse(execFileSync(process.execPath, [join(root, 'scripts/phase-2/task.mts'), ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 1_048_576, timeout: 4000, stdio: 'pipe', windowsHide: true }))
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
  const reply = (status: number, type: string, value: Buffer | string) => {
    res.writeHead(status, { 'Content-Type': type })
    res.end(value)
  }
  const type = 'application/json; charset=utf-8'
  const landing = req.method === 'GET' && req.url === '/'
  if (req.headers.host !== local || (!landing && (req.headers['sec-fetch-site'] === 'cross-site' ||
    (req.headers.origin !== undefined && req.headers.origin !== 'http://' + local))))
    return reply(403, type, '{"error":"local only"}')
  if (req.method === 'POST' && (req.url === '/api/dot/inbox' || req.url === '/api/codex/open' || req.url === '/api/codex/catalog' || req.url === '/api/codex/threads' || req.url === '/api/desktop/task')) {
    if (req.headers.origin !== 'http://'+local || req.headers['x-dotcode-session'] !== requestKey ||
        req.headers['content-type'] !== 'application/json')
      return reply(403,type,'{"error":"请从本地工作台发起连接。"}')
    if (connecting) return reply(409,type,'{"error":"已有一次读取在进行，请稍等。"}')
    connecting=true
    try {
      const chunks:Buffer[]=[]
      let size=0
      for await (const part of req) {
        const bytes=Buffer.isBuffer(part) ? part : Buffer.from(part)
        size+=bytes.length
        if(size>(req.url==='/api/dot/inbox'?16384:4096)) { return reply(413,type,'{"error":"请求太长。"}') }
        chunks.push(bytes)
      }
      const body=record(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      if(req.url === '/api/dot/inbox') {
        if(Object.keys(body).length!==2 || !Object.hasOwn(body,'text') || !Object.hasOwn(body,'source'))
          return reply(400,type,'{"error":"交接请求格式不正确。"}')
        // A project source must be one of the titles seen in this server session.
        if(body.source!==null && (typeof body.source!=='string' || !visibleThreads.has(body.source)))
          return reply(400,type,'{"error":"请返回项目列表，重新选择会话。"}')
        return reply(201,type,JSON.stringify(submit(body.text,body.source)))
      }
      if(req.url === '/api/desktop/task') {
        try {
          const id=taskId(body.id), repo=taskText(body.repo,1024)
          const result=writeCheckpoint(id,repo,taskText(body.goal,240),taskText(body.next,240),null)
          return reply(201,type,JSON.stringify(result))
        } catch {
          return reply(400,type,'{"error":"任务未保存。请检查任务 ID 是否已存在、目录是否为 Git 根目录，以及输入格式。"}')
        }
      }
      if(req.url === '/api/codex/catalog') {
        if(Object.keys(body).length!==1 || !Object.hasOwn(body,'cursor'))
          return reply(400,type,'{"error":"无法读取 Codex 会话。"}')
        const catalog=await desktopCatalog(body.cursor)
        if(body.cursor===null) visibleThreads.clear()
        for(const thread of catalog.threads){
          if(visibleThreads.size>=10000) break
          visibleThreads.add(thread.id)
        }
        return reply(200,type,JSON.stringify(catalog))
      }
      if(req.url === '/api/codex/open') {
        if(Object.keys(body).length!==1 || typeof body.id!=='string' || !visibleThreads.has(body.id))
          return reply(403,type,'{"error":"请刷新对话列表再试。"}')
        try {
          await openDesktopThread(body.id)
          return reply(200,type,'{"opened":true}')
        } catch { return reply(502,type,'{"error":"Windows 未能打开 Codex。请检查桌面版是否已安装。"}') }
      }
      if(Object.keys(body).length!==1 || !Object.hasOwn(body,'repo'))
        return reply(400,type,'{"error":"请选择一个仓库。"}')
      const result=await workspaceThreads(body.repo)
      return reply(200,type,JSON.stringify(result))
    } catch(error) {
      const safe=error instanceof Error && /^[\u3400-\u9fff]/u.test(error.message) ?
        error.message : '连接未完成。请检查本机 Codex 版本、授权目录与登录账号。'
      return reply(400,type,JSON.stringify({error:safe}))
    } finally { connecting=false }
  }
  if (req.method !== 'GET') return reply(405, type, '{"error":"read only"}')
  try {
    if (!req.url?.startsWith('/') || req.url.startsWith('//')) return reply(400, type, '{"error":"invalid route"}')
    const url = new URL(req.url, 'http://' + local)
    if (url.origin !== 'http://' + local) return reply(400, type, '{"error":"invalid route"}')
    const asset = assets.get(url.pathname)
    if (url.pathname==='/api/dot/inbox' && !url.search)
      return reply(200,type,JSON.stringify(recent()))
    if (asset && (!url.search || (url.pathname==='/dot' && url.searchParams.size===1 && url.searchParams.has('source'))))
      return reply(200, asset[1]!, readFileSync(join(root, 'workspace', asset[0]!)))
    if (url.pathname === '/api/desktop' && !url.search) return reply(200,type,JSON.stringify({app:'dotcode', key, requestKey}))
    if (url.pathname === '/api/tasks' && !url.search) return reply(200, type, JSON.stringify(task('list')))
    if (url.pathname === '/api/task' && url.searchParams.size === 1 && url.searchParams.has('id')) {
      const id = taskId(url.searchParams.get('id'))
      const model = record(task('show', '--id', id))
      return reply(200, type, JSON.stringify({ ...model, continuation: resumeLine(id) }))
    }
    return reply(404, type, '{"error":"not found"}')
  } catch { return reply(400, type, '{"error":"local checkpoint unavailable"}') }
})
server.listen(port, host, () => console.log('DotCode: http://' + local + '/'))
