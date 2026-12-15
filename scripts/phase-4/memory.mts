import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { check, record } from '../phase-0/protocol.mts'
import { localDir, root, save } from '../phase-0/local.mts'
import { getCheckpoint, taskId, taskText } from '../phase-2/task.mts'

const hash = (p: unknown) => createHash('sha256').update(JSON.stringify(p)).digest('hex')
const revFile = /^([0-9]{8})\.json$/
const [command,...args] = process.argv.slice(2)
const {values} = parseArgs({args,options:{id:{type:'string'}, 'base-revision':{type:'string'}, text:{type:'string'},
  source:{type:'string'}}})
const id = taskId(values.id)
// Require an existing task and keep project notes isolated by its stable ID.
getCheckpoint(id)
let parent = root
let exists = true
for (const segment of ['.dotcode','memory',id]) {
  parent = join(parent,segment)
  try {
    const s=lstatSync(parent)
    check(s.isDirectory() && !s.isSymbolicLink() && realpathSync(parent)===parent,'unsafe memory path')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    exists = false
    break
  }
}
let prior: string | null = null
const notes: Record<string,unknown>[] = []
if (exists) {
  const names = readdirSync(parent).filter(n=>revFile.test(n)).sort()
  for (const [index,name] of names.entries()) {
    const f=join(parent,name)
    const s=lstatSync(f)
    check(s.isFile() && !s.isSymbolicLink() && s.nlink===1 && s.size<=8192,'unsafe memory file')
    const envelope=record(JSON.parse(readFileSync(f,'utf8')))
    const note=record(envelope.note)
    check(note.schema==='dotcode.note.v1' && note.taskId===id && note.revision===index+1 &&
      Number(revFile.exec(name)?.[1])===index+1 && note.previous===prior && envelope.sha256===hash(note),
      'memory sequence or checksum mismatch')
    prior=hash(note)
    notes.push(note)
  }
}

if (command==='list') {
  check(!values.text && !values.source && !values['base-revision'],'unexpected list flags')
  console.log(JSON.stringify({id,revision:notes.length,notes}))
} else if (command==='append') {
  const base=values['base-revision']
  check(base && /^(0|[1-9][0-9]{0,7})$/.test(base) && Number(base)===notes.length,
    'memory revision changed; show current notes before appending')
  const source=values.source
  check(source==='user' || source==='dot' || source==='codex','source must be user, dot, or codex')
  const revision=notes.length+1
  check(revision<=99_999_999,'revision limit')
  const note={schema:'dotcode.note.v1',taskId:id,revision,previous:prior,source,
    text:taskText(values.text,1000),writtenAt:new Date().toISOString()}
  const dir=localDir('.dotcode','memory',id)
  save(join(dir,String(revision).padStart(8,'0')+'.json'),{note,sha256:hash(note)})
  console.log(JSON.stringify({id,revision}))
} else throw new Error('usage: memory.mts list|append --id task [--base-revision rev --source user|dot|codex --text note]')