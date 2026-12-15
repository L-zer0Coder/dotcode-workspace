import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { submit, fetchEntry, reply, recent } from '../scripts/workspace/dot-inbox.mts'

test('local Dot sends and receives a reply, independently of Codex and without overwrites',()=>{
  const base = mkdtempSync(join(tmpdir(),'dotcode-inbox-'))
  try {
    assert.deepEqual(recent(base),[])
    const task=submit('  连接测试  ',null,base)
    const another=submit('第二条','01912345-6789-7000-8000-000000000001',base)
    assert.equal(fetchEntry(task.id,base).text,'连接测试')
    assert.equal(fetchEntry(another.id,base).reply,null)
    assert.equal(fetchEntry(another.id,base).threadId,'01912345-6789-7000-8000-000000000001')
    assert.deepEqual(recent(base).map(v=>v.id).sort(),[task.id,another.id].sort())
    reply(task.id,'wiki 回执',base)
    assert.equal(fetchEntry(task.id,base).reply?.text,'wiki 回执')
    assert.throws(()=>reply(task.id,'duplicate',base),/存在/)
    assert.throws(()=>fetchEntry('../other',base),/编号/)
    assert.throws(()=>submit('bad','../other',base),/编号/)
    assert.throws(()=>submit('',null,base),/消息/)
  } finally { rmSync(base,{recursive:true,force:true}) }
})