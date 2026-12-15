import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '../phase-0/local.mts'
import { record } from '../phase-0/protocol.mts'
import { desktopKey } from './desktop-key.mts'

const distIndex = join(root, 'web', 'dist', 'index.html')
if (!existsSync(distIndex)) {
  const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')
  if (existsSync(viteBin)) {
    execFileSync(process.execPath, [viteBin, 'build', '--config', join(root, 'web', 'vite.config.ts')], {
      cwd: root, stdio: 'pipe', timeout: 60_000, windowsHide: true,
    })
  }
}

const key = desktopKey()
const hosts = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
const edge = hosts
  .map(name => process.env[name])
  .filter((s): s is string => !!s)
  .map(prefix => join(prefix, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
  .find(existsSync)

if (process.platform !== 'win32' || !edge) {
  console.error('需要 Windows 和 Microsoft Edge。也可以在项目目录运行 npm.cmd run board。')
  process.exit(1)
}

async function probe(port: number) {
  try {
    const r = await fetch('http://127.0.0.1:' + port + '/api/desktop', {
      redirect: 'manual',
      signal: AbortSignal.timeout(750),
    })
    if (!r.ok) return 'busy'
    const v = record(await r.json())
    return v.app === 'dotcode' && v.key === key ? 'mine' : 'busy'
  } catch (e) {
    return (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED' ? 'free' : 'busy'
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
let port: number | undefined
for (let p = 17316; p <= 17325; p++) {
  const state = await probe(p)
  if (state === 'mine') {
    port = p
    break
  }
  if (state !== 'free') continue
  const worker = spawn(process.execPath, [join(root, 'scripts', 'workspace', 'server.mts')], {
    cwd: root,
    env: { ...process.env, DOTCODE_PORT: String(p) },
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  })
  let failed = false
  worker.on('error', () => { failed = true })
  worker.unref()
  for (let retry = 0; retry < 25 && !failed; retry++) {
    await sleep(180)
    if ((await probe(p)) === 'mine') {
      port = p
      break
    }
  }
  if (port) break
}

if (!port) {
  console.error('无法启动 DotCode：本机端口不可用。')
  process.exit(1)
}

const url = 'http://127.0.0.1:' + port + '/'
if (process.argv.includes('--check')) {
  console.log(url)
} else {
  function launchBoard() {
    const win = spawn(edge!, ['--app=' + url, '--window-size=1280,860'], {
      cwd: root, detached: true, stdio: 'ignore', windowsHide: false,
    })
    win.on('error', () => {
      console.error('无法打开 Edge 独立窗口。请访问 ' + url)
      process.exitCode = 1
    })
    win.unref()
  }

  const hash = createHash('sha256')
    .update(readFileSync(join(root, 'scripts', 'workspace', 'DotCodeWindow.cs')))
    .digest('hex')
    .slice(0, 16)
  const shell = join(root, '.dotcode', 'windows-shell', hash, 'DotCodeWindow.exe')

  // Default: full-size Edge desktop app window (zero login).
  // Optional: --web-preview opens the dual-pane WebView2 preview window if built.
  if (!process.argv.includes('--web-preview') || !existsSync(shell)) {
    launchBoard()
  } else {
    const win = spawn(shell, [url], { cwd: root, detached: true, stdio: 'ignore', windowsHide: false })
    win.on('error', () => launchBoard())
    win.unref()
  }
}
