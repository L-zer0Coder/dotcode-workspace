import { execFile, spawn } from 'node:child_process'
import { existsSync, realpathSync, lstatSync } from 'node:fs'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { basename, isAbsolute, join, normalize } from 'node:path'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'
import { check, HistoryProbe, record, schemaNames } from '../phase-0/protocol.mts'
import { json, localDir, root } from '../phase-0/local.mts'

const run = promisify(execFile)
const cliOptions = { cwd:root, windowsHide:true, timeout:20000, encoding:'utf8' as const, maxBuffer:1_048_576 }

export function safeCliPath(input: string) {
  check(isAbsolute(input) && basename(input).toLowerCase() === 'codex.exe', '请选择本机的 Codex 可执行文件。')
  const resolved=realpathSync(input)
  const info=lstatSync(resolved)
  check(info.isFile() && basename(resolved).toLowerCase() === 'codex.exe','Codex 文件不可用。')
  return resolved
}

async function cli() {
  const configured=process.env.DOTCODE_CODEX_EXE
  if(configured) return safeCliPath(configured)
  const command = "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)"
  try {
    const pkg=(await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],cliOptions)).stdout.trim()
    if(pkg && isAbsolute(pkg)) {
      const app=join(pkg,'app','resources','codex.exe')
      if(existsSync(app)) return safeCliPath(app)
    }
  } catch {}
  try {
    const list=(await run('where.exe',['codex.exe'],cliOptions)).stdout.split(/\r?\n/).filter(Boolean)
    if(list[0]) return safeCliPath(list[0])
  } catch {}
  throw new Error('未找到桌面 Codex。请安装 Codex，或使用 DOTCODE_CODEX_EXE 指定本机 CLI。')
}

let discovery: Promise<{executable:string,version:string}> | null = null
async function discover() {
  if(!discovery) discovery=(async()=>{
    const executable=await cli()
    const raw=(await run(executable,['--version'],cliOptions)).stdout.trim()
    check(/^codex-cli [0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.-]+)?$/i.test(raw),'无法识别本机 Codex CLI 版本。')
    return {executable, version:raw}
  })()
  try { return await discovery } catch (err) {
    discovery=null
    throw err
  }
}

let listReady: Promise<void> | null=null
function prepareSchema(executable:string,version:string) {
  if(!listReady) listReady=(async()=>{
    const name=version.slice('codex-cli '.length)
    const base=localDir('.dotcode','desktop-bridge','v'+name,'json')
    const file=join(base,'ClientRequest.json')
    if(!existsSync(file)) await run(executable,['app-server','generate-json-schema','--out',base],cliOptions)
    const shape=record(json(file))
    check(Array.isArray(shape.oneOf),'本机 Codex 的协议格式无法识别。')
    const mapping=new Map(shape.oneOf.map(entry=>{
      const fields=record(record(entry).properties)
      return [record(fields.method).enum instanceof Array ? (record(fields.method).enum as unknown[])[0] : null,
        record(fields.params ?? {}).$ref]
    }))
    for(const name of ['initialize','thread/list'] as const)
      check(mapping.get(name)==='#/definitions/'+schemaNames[name],'本机 Codex 缺少必要的只读接口。')
    const flags=record(record(record(shape.definitions).ThreadListParams).properties)
    for(const k of ['cwd','currentAccountOnly','useStateDbOnly','limit','cursor','sortKey'])
      check(Object.hasOwn(flags,k),'当前 Codex 不支持按目录安全筛选会话。')
  })()
  return listReady.catch(err=>{listReady=null;throw err})
}

export async function workspaceThreads(input: unknown) {
  check(typeof input==='string' && isAbsolute(input) && input.length<=1024 && !/[\0\r\n]/.test(input),
    '请指定一个本地 Git 仓库根目录。')
  const workspace=normalize(realpathSync(input))
  gitSnapshot(workspace) // verifies it is a Git root; does not write to it
  return withClient(client=>client.workspaceList(workspace)).then(result=>({workspace,...result}))
}

export function desktopCatalog(cursor: unknown) {
  check(cursor===null || typeof cursor==='string','无法读取下一页。')
  return withClient(client=>client.desktopCatalog(cursor ?? undefined))
}

export async function openDesktopThread(id: string) {
  check(process.platform==='win32' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
    '无法打开本机 Codex 对话。')
  // The only interpolated value is a validated UUID; the action opens a URI, never runs a prompt.
  const command="Start-Process -FilePath 'codex://threads/"+id+"' -ErrorAction Stop"
  await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],cliOptions)
}

const DOT_URI = 'https://chatgpt.com/dots'
const DOT_ARGS = ['--app-uri-handler', '--single-argument', DOT_URI]

async function locateChatGptDesktop(): Promise<string> {
  const localAppData = process.env.LOCALAPPDATA
  if (localAppData && isAbsolute(localAppData)) {
    const alias = join(localAppData, 'Microsoft', 'WindowsApps', 'chatgpt-desktop.exe')
    if (existsSync(alias)) return alias
  }
  const command = "(Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)"
  try {
    const pkg = (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], cliOptions)).stdout.trim()
    if (pkg && isAbsolute(pkg)) {
      const exe = join(pkg, 'app', 'ChatGPT.exe')
      if (existsSync(exe)) {
        const resolved = realpathSync(exe)
        const info = lstatSync(resolved)
        if (info.isFile() && basename(resolved).toLowerCase() === 'chatgpt.exe') return resolved
      }
    }
  } catch {}
  throw new Error('未找到本机 ChatGPT 桌面版。请先在 Windows 安装并登录 ChatGPT 桌面客户端。')
}

export async function openDesktopDot() {
  check(process.platform === 'win32', '仅支持在 Windows 本机唤起 ChatGPT 桌面版。')
  const executable = await locateChatGptDesktop()
  const child = spawn(executable, DOT_ARGS, { cwd: root, detached: true, stdio: 'ignore', windowsHide: false })
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', () => resolve())
    child.once('error', () => reject(new Error('未能唤起本机 ChatGPT 桌面版。')))
  })
  child.unref()
}

async function withClient<T>(read:(client:HistoryProbe)=>Promise<T>) {
  const {executable,version}=await discover()
  await prepareSchema(executable,version)
  const child=spawn(executable,['app-server','--stdio'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']})
  child.stderr.resume() // never publish CLI stderr or conversation text
  const client=new HistoryProbe(child.stdout,child.stdin,null,12000)
  child.on('error',()=>client.stop('本机 Codex 无法启动。'))
  const closed=once(child,'close').then(()=>true,()=>true)
  try {
    await client.initialize()
    return {version,...await read(client)}
  } finally {
    child.stdin.end()
    const timer=AbortSignal.timeout(1800)
    await Promise.race([closed,new Promise<void>(resolve=>timer.addEventListener('abort',()=>resolve(),{once:true}))])
    if(child.exitCode===null && child.pid) child.kill() // only our own directly spawned read-only process
  }
}