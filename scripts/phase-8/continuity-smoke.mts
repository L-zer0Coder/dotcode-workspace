import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, renameSync, realpathSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { check } from '../phase-0/protocol.mts'
import { root } from '../phase-0/local.mts'

const dot = (script: string, ...args: string[]) => execFileSync(process.execPath,[join(root,'scripts',script),...args],
  {cwd:root,encoding:'utf8',stdio:'pipe',timeout:15000,windowsHide:true}).trim()
const json = (script: string, ...args: string[]) => JSON.parse(dot(script,...args))
const expectFailure = (expected: RegExp, script: string, ...args: string[]) => {
  let matched = false
  try { dot(script,...args) } catch (e) { matched = expected.test(String((e as {stderr?:unknown}).stderr)) }
  check(matched,'expected controlled refusal: ' + expected)
}
const fixture = dot('phase-0/dot-resume.mts','prepare')
check(/^dot-resume-[0-9a-f-]{36}$/.test(fixture),'invalid test sandbox')
const fixtureDir=join(root,'artifacts','phase-0',fixture)
const repo=join(fixtureDir,'task-b')
const scratch=join(fixtureDir,'registry')
mkdirSync(scratch)
const id='qa-'+randomUUID().slice(0,12), dest=id+'-backup'
const task='phase-2/task.mts', session='phase-3/session.mts', backup='phase-8/backup.mts'
const git = (...args: string[]) => execFileSync('git',['-C',repo,'-c','user.name=DotCode Fixture',
  '-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath='+join(fixtureDir,'empty-hooks'),...args],
  { windowsHide:true,stdio:'pipe',timeout:15000 })
json(task,'new','--id',id,'--repo',repo,'--goal','Test continuity','--next','Update one small fixture')
const first = json(session,'begin','--id',id)
check(!('token' in first),'lease token was disclosed')
expectFailure(/already has a DotCode writer/,session,'begin','--id',id)
const file=join(repo,'search.txt')
writeFileSync(file,'search updated\n')
expectFailure(/clean committed workspace/,session,'finish','--id',id,'--session',first.sessionId,'--next','Review')
expectFailure(/cannot abort changed work/,session,'abort','--id',id,'--session',first.sessionId)
git('add','--','search.txt'); git('commit','-m','Fixture continuation')
const final=json(session,'finish','--id',id,'--session',first.sessionId,'--next','Review')
check(final.revision===2 && final.released===true,'revision or release missing')
const newer=json(session,'begin','--id',id)
check(newer.revision===2 && newer.next==='Review','wrong continuation')
json(session,'abort','--id',id,'--session',newer.sessionId)
const pack = json(backup,'save','--id',id)
check(/^task-backup-[0-9a-f-]{36}$/.test(pack.backup),'invalid backup')
json(backup,'restore','--id',dest,'--backup',pack.backup,'--repo',repo)
const cp = json(task,'resume','--id',dest)
check(cp.revision===1 && cp.goal==='Test continuity' && cp.next==='Review','restore does not preserve context')
expectFailure(/checkpoint changed/,backup,'restore','--id',dest,'--backup',pack.backup,'--repo',repo)
const backupFile=join(root,'artifacts','phase-0',pack.backup,'checkpoint.json')
const original=readFileSync(backupFile,'utf8')
writeFileSync(backupFile,original.replace('"next": "Review"','"next": "Tampered"'))
expectFailure(/fail checksum/,backup,'restore','--id',dest+'-bad','--backup',pack.backup,'--repo',repo)
writeFileSync(backupFile,original)
const memory='phase-4/memory.mts'
const note=json(memory,'append','--id',id,'--base-revision','0','--source','dot','--text','Fixture decision')
check(note.revision===1,'first memory revision missing')
expectFailure(/revision changed/,memory,'append','--id',id,'--base-revision','0','--source','codex','--text','Do not overwrite')
const existing=json(memory,'list','--id',id)
check(existing.revision===1 && existing.notes[0].text==='Fixture decision','memory was overwritten')
const restored=json(memory,'list','--id',dest)
check(restored.notes.length===0,'notes leaked across task IDs')
const handback=json('phase-5/handback.mts',id)
check(handback.sent===false && handback.file==='CONTINUE.md','manual handback missing or unexpectedly sent')
const memoryBase=join(root,'.dotcode','memory')
const memoryFrom=join(memoryBase,id)
check(realpathSync(memoryBase)===memoryBase && realpathSync(memoryFrom)===memoryFrom &&
  !lstatSync(memoryFrom).isSymbolicLink(),'unsafe note fixture')
renameSync(memoryFrom,join(fixtureDir,'memory-fixture'))
const base=join(root,'.dotcode','tasks')
check(realpathSync(base)===base && realpathSync(scratch)===scratch,'fixture cleanup outside intended paths')
for(const name of [id,dest]){
  const from=join(base,name)
  check(!lstatSync(from).isSymbolicLink() && realpathSync(from)===from,'unsafe fixture')
  renameSync(from,join(scratch,name))
}
console.log('PASS: exclusive begin; dirty finish/abort refused; commit-and-resume; backup restored; tampering rejected; versioned notes and manual handback passed')