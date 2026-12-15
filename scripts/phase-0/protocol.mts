import { isAbsolute, normalize } from 'node:path'
import type { Readable, Writable } from 'node:stream'

// The subset of the reviewed App Server schema this probe sends.
// Runtime validation of the installed schema lives in probe.mts.
type Params = {
  initialize: {
    clientInfo: { name: string; title: string; version: string }
    capabilities: { experimentalApi: boolean; requestAttestation: boolean }
  }
  'thread/list': {
    includedThreadIds?: string[]; cwd?: string; cursor?: string; sortKey?: "updated_at"; limit: number; currentAccountOnly: boolean
    useStateDbOnly: boolean; modelProviders: string[]
    sourceKinds: ('cli' | 'vscode' | 'appServer' | 'exec')[]
  }
  'thread/read': { threadId: string; includeTurns: false }
  'thread/turns/list': { threadId: string; itemsView: 'summary'; sortDirection: 'asc'; limit: number; cursor?: string }
  'thread/items/list': { threadId: string; turnId?: string; sortDirection: 'asc'; limit: number; cursor?: string }
}


export const schemaNames = {
  initialize: 'InitializeParams',
  'thread/list': 'ThreadListParams',
  'thread/read': 'ThreadReadParams',
  'thread/turns/list': 'ThreadTurnsListParams',
  'thread/items/list': 'ThreadItemsListParams',
} as const satisfies Record<keyof Params, string>

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), 'invalid object')
  return value as Record<string, unknown>
}

export function identifier(value: unknown): string {
  check(typeof value === 'string' && /^[\w.:-]{1,256}$/.test(value), 'invalid identifier')
  return value
}

export class RpcError extends Error {
  code: number
  constructor(code: number) {
    // Server messages and data may include user text or private filesystem paths.
    super('server error ' + code)
    this.code = code
  }
}

type Pending = {
  id: number
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

// One request at a time. No arbitrary method, prompt, subscription or approval API.
export class HistoryProbe {
  #output: Writable
  #id: string | null
  #timeout: number
  #pending?: Pending
  #next = 0
  #closed = false
  #ready = false
  #buffer = ''
  #decoder = new TextDecoder('utf-8', { fatal: true })
  methods: string[] = []

  constructor(input: Readable, output: Writable, threadId: string | null, timeout = 15000) {
    if (threadId !== null) {
      check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(threadId), 'expected a thread UUID')
    }
    this.#id = threadId
    this.#timeout = timeout
    this.#output = output
    input.on('data', chunk => this.#consume(chunk))
    input.on('error', () => this.stop('stdout error'))
    input.on('end', () => this.stop('stdout ended'))
    output.on('error', () => this.stop('stdin error'))
  }

  stop(reason: string) {
    this.#closed = true
    if (this.#pending) {
      clearTimeout(this.#pending.timer)
      this.#pending.reject(new Error(reason))
      this.#pending = undefined
    }
  }

  #consume(chunk: Buffer) {
    if (this.#closed) return
    try {
      this.#buffer += this.#decoder.decode(chunk, { stream: true })
      let cut: number
      while ((cut = this.#buffer.indexOf('\n')) !== -1) {
        check(cut <= 8_388_608, 'oversized line')
        const line = this.#buffer.slice(0, cut).trim()
        this.#buffer = this.#buffer.slice(cut + 1)
        if (!line) continue
        const msg = record(JSON.parse(line))
        if (typeof msg.method === 'string' && !('id' in msg)) continue
        const request = this.#pending
        check(!('method' in msg) && request && msg.id === request.id, 'unexpected response')
        check(('result' in msg) !== ('error' in msg), 'ambiguous response')
        if ('error' in msg) {
          const code = record(msg.error).code
          check(typeof code === 'number' && Number.isInteger(code), 'invalid error code')
          request.reject(new RpcError(code))
        } else request.resolve(msg.result)
        clearTimeout(request.timer)
        this.#pending = undefined
      }
      check(this.#buffer.length <= 8_388_608, 'oversized line')
    } catch {
      this.stop('invalid or oversized JSONL, response ID or server request')
    }
  }

  #request<M extends keyof Params>(method: M, params: Params[M]): Promise<unknown> {
    check(!this.#closed && !this.#pending && Object.hasOwn(schemaNames, method), 'session unavailable')
    check(method === 'initialize' ? this.#next === 0 : this.#ready, 'handshake required')
    const id = ++this.#next
    this.methods.push(method)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop('request timed out'), this.#timeout)
      this.#pending = { id, resolve, reject, timer }
      this.#output.write(JSON.stringify({ id, method, params }) + '\n')
    })
  }

  async initialize() {
    const result = record(await this.#request('initialize', {
      clientInfo: { name: 'dotcode_phase0', title: 'DotCode Phase 0', version: '0.0.0' },
      capabilities: { experimentalApi: false, requestAttestation: false },
    }))
    check(!this.#closed && typeof result.userAgent === 'string', 'invalid handshake')
    this.#output.write('{"method":"initialized"}\n')
    this.methods.push('initialized')
    this.#ready = true
  }

  async list() {
    const result = record(await this.#request('thread/list', {
      includedThreadIds: this.#id ? [this.#id] : [], limit: 1,
      currentAccountOnly: true, useStateDbOnly: true, modelProviders: [],
      sourceKinds: ['cli', 'vscode', 'appServer', 'exec'],
    }))
    check(Array.isArray(result.data) && result.data.length <= 1 && result.nextCursor === null,
      'unexpected list size or cursor')
    if (result.data.length) check(this.#id && record(result.data[0]).id === this.#id, 'out-of-scope thread')
    return result.data.length
  }

  // Scope every discovery request to an explicitly authorized repository.
  async workspaceList(workspace: string) {
    check(this.#id === null && isAbsolute(workspace) && workspace.length <= 1024, 'invalid workspace scope')
    const equivalent = (a: string,b: string) => {
      const canon = (value:string) => normalize(value.replace(/^\\\\\?\\/, ''))
      return process.platform === 'win32' ? canon(a).toLowerCase() === canon(b).toLowerCase() : canon(a) === canon(b)
    }
    const result=record(await this.#request('thread/list', {
      cwd: workspace, limit:40, currentAccountOnly:true, useStateDbOnly:true, modelProviders:[],
      sourceKinds:['cli','vscode','appServer','exec'],
    }))
    check(Array.isArray(result.data) && result.data.length<=40,'invalid workspace discovery response')
    const threads=result.data.map((item:unknown)=>{
      const value=record(item)
      check(typeof value.cwd==='string' && equivalent(value.cwd,workspace),'unexpected workspace in discovery')
      const id=identifier(value.id)
      check(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),'unexpected history ID')
      const name=typeof value.name==='string' ? value.name : ''
      return {id,name:name.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,140),updatedAt:
        Number.isSafeInteger(value.updatedAt) ? value.updatedAt : null}
    })
    return {threads,truncated:typeof result.nextCursor==='string' && result.nextCursor.length>0}
  }

  // The launcher uses only the active account's indexed conversation metadata.
  async desktopCatalog(cursor?: string) {
    check(this.#id === null && (cursor === undefined ||
      (cursor.length > 0 && cursor.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(cursor))), 'invalid catalog scope')
    const result = record(await this.#request('thread/list',{
      limit:60, currentAccountOnly:true, useStateDbOnly:true, modelProviders:[],
      sourceKinds:['cli','vscode','appServer'], sortKey:'updated_at', ...(cursor===undefined ? {} : {cursor}),
    }))
    check(Array.isArray(result.data) && result.data.length<=60,'invalid catalog response')
    const next=result.nextCursor
    check(next===null || (typeof next==='string' && next.length>0 && next.length<=1024 &&
      !/[\u0000-\u001f\u007f]/.test(next) && next!==cursor),'invalid catalog pagination')
    const threads=result.data.flatMap((item:unknown)=>{
      const entry=record(item)
      if(typeof entry.id!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(entry.id)) return []
      const workspace=typeof entry.cwd==='string' && entry.cwd.length<=1024 &&
        !/[\u0000-\u001f\u007f]/.test(entry.cwd) && isAbsolute(entry.cwd)
        ? normalize(entry.cwd.replace(/^\\\\\?\\/, '')) : null
      return [{id:entry.id, name:typeof entry.name==='string' ?
        entry.name.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,160) : '',
        workspace, updatedAt:Number.isSafeInteger(entry.updatedAt)? entry.updatedAt as number : null}]
    })
    return {threads,nextCursor:next}
  }

  #target() {
    // A nil UUID is only used to verify error routing in the isolated empty home.
    return this.#id ?? '00000000-0000-0000-0000-000000000000'
  }

  async read() {
    const result = record(await this.#request('thread/read', { threadId: this.#target(), includeTurns: false }))
    const thread = record(result.thread)
    check(this.#id && thread.id === this.#id && typeof thread.cwd === 'string', 'thread mismatch')
    return thread
  }

  turns(cursor?: string) {
    return this.#request('thread/turns/list', {
      threadId: this.#target(), itemsView: 'summary', sortDirection: 'asc', limit: 2, cursor,
    })
  }

  items(turnId?: string, cursor?: string) {
    check(!this.#id || turnId, 'a selected turn is required')
    return this.#request('thread/items/list', {
      threadId: this.#target(), turnId, sortDirection: 'asc', limit: 5, cursor,
    })
  }
}

export async function* pages(fetch: (cursor?: string) => Promise<unknown>) {
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let count = 0; count < 100; count++) {
    const page = record(await fetch(cursor))
    check(Array.isArray(page.data), 'invalid page')
    const next = page.nextCursor
    check(next === null || (typeof next === 'string' && next.length > 0 && !seen.has(next)),
      'invalid or repeated cursor')
    yield page.data.map(record)
    if (next === null) return
    seen.add(next)
    cursor = next
  }
  throw new Error('phase 0 page limit reached, incomplete history')
}
