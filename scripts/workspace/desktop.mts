import { desktopKey } from './desktop-key.mts'
import { spawn } from 'node:child_process'

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '../phase-0/local.mts'
import { record } from '../phase-0/protocol.mts'

const key = desktopKey()
const hosts = ['ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA']
const edge = hosts.map(name=>process.env[name]).filter((s):s is string=>!!s)
  .map(prefix=>join(prefix,'Microsoft','Edge','Application','msedge.exe')).find(existsSync)
if (process.platform !== 'win32' || !edge) {
  console.error('需要 Windows 和 Microsoft Edge。也可以在项目目录运行 npm.cmd run board。')
  process.exit(1)
}
async function probe(port:number) {
  try {
    const r=await fetch('http://127.0.0.1:'+port+'/api/desktop',{redirect:'manual',signal:AbortSignal.timeout(750)})
    if(!r.ok) return 'busy'
    const v=record(await r.json())
    return v.app==='dotcode' && v.key===key ? 'mine' : 'busy'
  } catch (e) {
    return (e as {cause?:{code?:string}}).cause?.code==='ECONNREFUSED' ? 'free' : 'busy'
  }
}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
let port:number|undefined
for(let p=17316;p<=17325;p++){
  const state=await probe(p)
  if(state==='mine'){port=p;break}
  if(state!=='free') continue
  const worker=spawn(process.execPath,[join(root,'scripts','workspace','server.mts')],
    {cwd:root, env:{...process.env,DOTCODE_PORT:String(p)},detached:true,windowsHide:true,stdio:'ignore'})
  let failed=false
  worker.on('error',()=>{failed=true})
  worker.unref()
  for(let retry=0;retry<20&&!failed;retry++){
    await sleep(180)
    if(await probe(p)==='mine'){port=p;break}
  }
  if(port)break
}
if(!port) { console.error('无法启动 DotCode：本机端口不可用。'); process.exit(1) }
const url='http://127.0.0.1:'+port+'/'
if(process.argv.includes('--check')) {
  console.log(url)
} else {
  const window=spawn(edge,['--app='+url],{cwd:root,detached:true,stdio:'ignore',windowsHide:false})
  window.on('error',()=>{console.error('Could not open the Edge app window. Open '+url);process.exitCode=1})
  window.unref()
}
