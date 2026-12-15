import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { HistoryProbe, pages, RpcError } from '../scripts/phase-0/protocol.mts'

const selected = '01912345-6789-7000-8000-000000000001'

function fixture(thread: string | null = selected, timeout = 500) {
  const input = new PassThrough()
  const output = new PassThrough()
  const sent: { id?: number, method: string, params?: Record<string, unknown> }[] = []
  output.on('data', chunk => sent.push(JSON.parse(chunk.toString())))
  const client = new HistoryProbe(input, output, thread, timeout)
  function send(obj: unknown) {
    // Split multibyte UTF-8, CRLF and JSON tokens across arbitrary transport chunks.
    for (const byte of Buffer.from(JSON.stringify(obj) + '\r\n')) input.write(Buffer.from([byte]))
  }
  async function start() {
    const ready = client.initialize()
    send({ method: 'unrecognized/notification' })
    send({ id: 1, result: { userAgent: '测试' } })
    await ready
  }
  return { client, input, sent, send, start }
}

test('mock: split JSONL, notification, exact ID filter and sequential handshake', async () => {
  const { client, sent, start, send } = fixture()
  await assert.rejects(client.list(), /handshake/)
  await start()
  const list = client.list()
  send({ id: 2, result: { data: [{ id: selected }], nextCursor: null } })
  assert.equal(await list, 1)
  assert.deepEqual(sent.at(-1)?.params?.includedThreadIds, [selected])
  assert.equal(sent.at(-1)?.params?.currentAccountOnly, true)
  assert.equal(sent.at(-1)?.params?.useStateDbOnly, true)
  const metadata = client.read()
  send({ id: 3, result: { thread: { id: selected, cwd: 'D:\\示例 仓库' } } })
  assert.equal((await metadata).cwd, 'D:\\示例 仓库')
  assert.equal(sent.at(-1)?.params?.includeTurns, false)
  const turns = client.turns('opaque!')
  send({ id: 4, result: { data: [], nextCursor: null } })
  await turns
  assert.equal(sent.at(-1)?.params?.itemsView, 'summary')
  assert.equal(sent.at(-1)?.params?.cursor, 'opaque!')
  const items = client.items('t-1')
  send({ id: 5, result: { data: [], nextCursor: null } })
  await items
  assert.equal(sent.at(-1)?.params?.turnId, 't-1')
  assert.deepEqual(sent.map(s => s.method), [
    'initialize', 'initialized', 'thread/list', 'thread/read', 'thread/turns/list', 'thread/items/list',
  ])
  assert.throws(() => client.items(), /selected turn/)
})

test('mock: no target means match nothing, never list unrelated threads', async () => {
  const { client, start, sent, send } = fixture(null)
  await start()
  const list = client.list()
  assert.deepEqual(sent.at(-1)?.params?.includedThreadIds, [])
  send({ id: 2, result: { data: [{ id: selected }], nextCursor: null } })
  await assert.rejects(list, /out-of-scope/)
  assert.throws(() => fixture('not-a-uuid'), /UUID/)
})

test('mock: reject mismatched thread and server data disclosure', async () => {
  const { client, start, send } = fixture()
  await start()
  const metadata = client.read()
  send({ id: 2, result: { thread: { id: 'other', cwd: '.' } } })
  await assert.rejects(metadata, /thread mismatch/)
  const items = client.items('t-1')
  send({ id: 3, error: { code: -32602, message: 'private message', data: 'private data' } })
  await assert.rejects(items, e => e instanceof RpcError && e.code === -32602 && !String(e).includes('private'))
})

for (const bad of ['oops', '{"id":7,"result":{}}', '{"id":1,"method":"approval"}',
  '{"id":1,"result":{},"error":{}}']) {
  test('mock: reject malformed or unsolicited frame ' + bad, async () => {
    const { client, input } = fixture()
    const ready = client.initialize()
    input.write(bad + '\n')
    await assert.rejects(ready, /invalid/)
  })
}

test('mock: timeout and process exit close pending requests', async () => {
  const one = fixture(selected, 10)
  await assert.rejects(one.client.initialize(), /timed out/)
  const two = fixture()
  const init = two.client.initialize()
  two.input.end()
  await assert.rejects(init, /ended/)
})

test('mock: opaque pagination across empty page, loop rejection and incomplete data', async () => {
  const cursors: (string | undefined)[] = []
  const records = await Array.fromAsync(pages(async cursor => {
    cursors.push(cursor)
    return cursor ? { data: [{ id: 'item' }], nextCursor: null } : { data: [], nextCursor: 'opaque/+=?' }
  }))
  assert.deepEqual(cursors, [undefined, 'opaque/+=?'])
  assert.deepEqual(records, [[], [{ id: 'item' }]])
  await assert.rejects(Array.fromAsync(pages(async () => ({ data: [], nextCursor: 'loop' }))), /repeated/)
  await assert.rejects(Array.fromAsync(pages(async () => ({ data: [] }))), /invalid/)
  let i = 0
  await assert.rejects(Array.fromAsync(pages(async () => ({ data: [], nextCursor: String(i++) }))), /incomplete/)
})


test('desktop list shows only explicit-workspace names and does not return previews',async()=>{
  const {client,start,sent,send}=fixture(null)
  await start()
  const repo=process.platform==='win32'?'C:\\example':'/example'
  const result=client.workspaceList(repo)
  assert.deepEqual(sent.at(-1)?.params?.cwd,repo)
  assert.equal(sent.at(-1)?.params?.currentAccountOnly,true)
  assert.equal(sent.at(-1)?.params?.useStateDbOnly,true)
  send({id:2,result:{data:[{id:selected,cwd:repo,name:'Name',preview:'private context',updatedAt:123}],nextCursor:null}})
  assert.deepEqual(await result,{threads:[{id:selected,name:'Name',updatedAt:123}],truncated:false})
})

test('desktop list rejects results from another repository',async()=>{
  const {client,start,send}=fixture(null)
  await start()
  const repo=process.platform==='win32'?'C:\\example':'/example'
  const other=process.platform==='win32'?'C:\\different':'/different'
  const result=client.workspaceList(repo)
  send({id:2,result:{data:[{id:selected,cwd:other,preview:'private context'}],nextCursor:null}})
  await assert.rejects(result,/unexpected workspace/)
})

test('desktop catalog reads indexed current-account titles without a supplied directory',async()=>{
  const {client,start,sent,send}=fixture(null)
  await start()
  const repo=process.platform==='win32'?'C:\\example':'/example'
  const first=client.desktopCatalog()
  assert.equal(sent.at(-1)?.params?.cwd,undefined)
  assert.equal(sent.at(-1)?.params?.currentAccountOnly,true)
  assert.equal(sent.at(-1)?.params?.useStateDbOnly,true)
  assert.equal(sent.at(-1)?.params?.sortKey,'updated_at')
  send({id:2,result:{data:[{id:selected,cwd:repo,name:'Project',preview:'private',path:'private',updatedAt:123}],nextCursor:'opaque!'}})
  assert.deepEqual(await first,{threads:[{id:selected,name:'Project',workspace:repo,updatedAt:123}],nextCursor:'opaque!'})
  const second=client.desktopCatalog('opaque!')
  assert.equal(sent.at(-1)?.params?.cursor,'opaque!')
  send({id:3,result:{data:[{id:selected,cwd:'.',name:' ',updatedAt:null},{id:'codex://invalid'}],nextCursor:null}})
  assert.deepEqual(await second,{threads:[{id:selected,name:'',workspace:null,updatedAt:null}],nextCursor:null})
})

test('desktop catalog rejects repeated and unsanitized pagination cursors',async()=>{
  const {client,start,send}=fixture(null)
  await start()
  await assert.rejects(client.desktopCatalog('line\nbreak'),/invalid catalog scope/)
  const list=client.desktopCatalog('repeated')
  send({id:2,result:{data:[],nextCursor:'repeated'}})
  await assert.rejects(list,/invalid catalog pagination/)
})
