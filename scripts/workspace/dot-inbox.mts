import { randomUUID } from 'node:crypto'
import { mkdirSync, openSync, closeSync, writeFileSync, renameSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root } from '../phase-0/local.mts'

export const inboxRoot = join(root,'.dotcode','dot-inbox-v1')
export const entryId = (v:unknown):v is string => typeof v==='string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
interface Draft {id:string; text:string; threadId:string|null; createdAt:string}
interface Reply {text:string; repliedAt:string}

function message(v:unknown, max:number) {
  if(typeof v!=='string' || !v.trim() || v.length>max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v))
    throw new Error('请填写有效消息，并检查字数。')
  return v.trim()
}
function location(base:string,id:string,suffix:'request'|'reply') {
  if(!entryId(id)) throw new Error('交接编号无效。')
  return join(base,id+'.'+suffix+'.json')
}
function writeExclusive(file:string,data:object) {
  const lock=file+'.lock'
  const fd=openSync(lock,'wx')
  const temporary=file+'.'+randomUUID()+'.tmp'
  try {
    try {
      readFileSync(file)
      throw new Error('此记录已经存在。')
    } catch(e) {
      if((e as NodeJS.ErrnoException).code!=='ENOENT') throw e
    }
    writeFileSync(temporary,JSON.stringify(data)+'\n',{flag:'wx'})
    renameSync(temporary,file)
  } finally {
    closeSync(fd)
    for(const name of [temporary,lock]) try {unlinkSync(name)} catch {}
  }
}
export function submit(text:unknown,source:unknown,base=inboxRoot) {
  if(source!==null && !entryId(source)) throw new Error('会话编号无效。')
  const draft:Draft={id:randomUUID(),text:message(text,2000),threadId:source,createdAt:new Date().toISOString()}
  mkdirSync(base,{recursive:true})
  writeExclusive(location(base,draft.id,'request'),draft)
  return draft
}
export function fetchEntry(id:string,base=inboxRoot) {
  const draft=JSON.parse(readFileSync(location(base,id,'request'),'utf8')) as Draft
  if(draft.id!==id || (draft.threadId!==null && !entryId(draft.threadId))) throw new Error('交接记录不匹配。')
  const clean:Draft={id,threadId:draft.threadId,text:message(draft.text,2000),createdAt:draft.createdAt}
  try {
    const result=JSON.parse(readFileSync(location(base,id,'reply'),'utf8')) as Reply
    return {...clean,reply:{text:message(result.text,5000),repliedAt:result.repliedAt}}
  } catch(e) {
    if((e as NodeJS.ErrnoException).code!=='ENOENT') throw e
    return {...clean,reply:null}
  }
}
export function reply(id:string,text:unknown,base=inboxRoot) {
  fetchEntry(id,base)
  const value:Reply={text:message(text,5000),repliedAt:new Date().toISOString()}
  writeExclusive(location(base,id,'reply'),value)
  return value
}
export function recent(base=inboxRoot) {
  let files:string[]
  try { files=readdirSync(base) } catch(e) {
    if((e as NodeJS.ErrnoException).code==='ENOENT') return []
    throw e
  }
  return files.filter(file=>file.endsWith('.request.json')).map(file=>file.slice(0,-13))
    .filter(entryId).map(id=>fetchEntry(id,base)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,40)
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, , action, id, text] = process.argv
  try {
    if(action==='read' && id && text===undefined) console.log(JSON.stringify(fetchEntry(id)))
    else if(action==='reply' && id && text!==undefined) console.log(JSON.stringify(reply(id,text)))
    else throw new Error('Usage: dot-inbox.mts read ID | reply ID TEXT')
  } catch(e) {console.error(e instanceof Error?e.message:'本地交接失败');process.exitCode=1}
}
