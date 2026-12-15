import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { check, HistoryProbe, identifier, pages, record, RpcError, schemaNames } from './protocol.mts'
import { digest, json, newRun, root, save } from './local.mts'

function schemaCheck(version: string) {
  const directory = version === 'codex-cli 0.177.4' ? 'desktop' : 'desktop-0.178.0-alpha.5'
  const base = join(root, '.dotcode', 'schemas', directory, 'json')
  const schema = record(json(join(base, 'ClientRequest.json')))
  const definitions = record(schema.definitions)
  check(Array.isArray(schema.oneOf), 'invalid schema')
  const methods = new Map<string, unknown>()
  for (const entry of schema.oneOf) {
    const props = record(entry.properties)
    const names = record(props.method).enum
    check(Array.isArray(names) && names.length === 1, 'invalid method name')
    methods.set(names[0], record(props.params ?? {}).$ref)
  }
  for (const [name, type] of Object.entries(schemaNames)) {
    check(methods.get(name) === '#/definitions/' + type, 'unsupported schema: ' + name)
  }
  const filter = record(record(definitions.ThreadListParams).properties)
  for (const name of ['includedThreadIds', 'useStateDbOnly', 'currentAccountOnly']) {
    check(Object.hasOwn(filter, name), 'unsupported filter: ' + name)
  }
  const notify = record(json(join(base, 'ClientNotification.json')))
  check(Array.isArray(notify.oneOf) && notify.oneOf.some(n => n.properties.method.enum.includes('initialized')),
    'missing initialized notification')
  return digest(readFileSync(join(base, 'ClientRequest.json')))
}

// Empty installation, no real target, no saved history. Report only numeric errors.
async function negative(client: HistoryProbe) {
  check(await client.list() === 0, 'expected empty list')
  const errors: Record<string, number> = {}
  for (const [name, query] of [
    ['thread/read', () => client.read()],
    ['thread/turns/list', () => client.turns()],
    ['thread/items/list', () => client.items()],
  ] as const) {
    try { await query() } catch (e) {
      if (!(e instanceof RpcError)) throw e
      errors[name] = e.code
      continue
    }
    throw new Error('unexpected data in empty installation')
  }
  return { listCount: 0, errors, realThreadVerified: false }
}

// For a user-selected thread, keep only identifiers, timestamps, types and counts.
// Do not write messages, tool output, reasoning, file contents or credentials.
async function selected(client: HistoryProbe, id: string, repo: string, dir: string) {
  const listCount = await client.list()
  check(listCount === 1, 'selected ID not visible in scoped list, verify account or export manually')
  const thread = await client.read()
  check(thread.cwd === repo || String(thread.cwd).replace(/^\\\\\?\\/, '') === repo, 'workspace mismatch')
  const turns = new Map<string, { id: string, status: string, startedAt: unknown, completedAt: unknown }>()
  let turnPages = 0
  for await (const batch of pages(cursor => client.turns(cursor))) {
    turnPages++
    for (const turn of batch) {
      const key = identifier(turn.id)
      check(!turns.has(key) && turn.itemsView === 'summary', 'unexpected turn or duplicate')
      turns.set(key, { id: key, status: identifier(turn.status), startedAt: time(turn.startedAt),
        completedAt: time(turn.completedAt) })
    }
  }
  check(turns.size > 0, 'no turns')
  const turnId = [...turns.keys()].at(-1)!
  const items = new Map<string, { id: string, type: string, turnId: string,
    startedAtMs: unknown, completedAtMs: unknown }>()
  let itemPages = 0
  for await (const batch of pages(cursor => client.items(turnId, cursor))) {
    itemPages++
    for (const entry of batch) {
      const item = record(entry.item)
      const key = identifier(item.id)
      check(entry.turnId === turnId && !items.has(key), 'wrong turn or duplicate item')
      items.set(key, { id: key, type: identifier(item.type), turnId,
        startedAtMs: time(entry.startedAtMs), completedAtMs: time(entry.completedAtMs) })
    }
  }
  check(items.size > 0, 'no items in latest turn')
  const after = await client.read()
  check(after.updatedAt === thread.updatedAt && after.cwd === thread.cwd, 'thread changed, discard sample')
  save(join(dir, 'index.json'), { id, workspaceBinding: digest(repo), updatedAt: time(thread.updatedAt), status: identifier(record(thread.status).type),
    turns: [...turns.values()], sampledTurn: turnId, items: [...items.values()] })
  return { listCount, turnPages, turns: turns.size, itemPages, latestTurnItems: items.size,
    realThreadVerified: true, handoffReady: false }
}

function time(value: unknown) {
  check(value === null || Number.isSafeInteger(value), 'invalid timestamp')
  return value
}

async function main() {
  const { values } = parseArgs({ options: { cli: { type: 'string' }, 'thread-id': { type: 'string' },
    repo: { type: 'string' } } })
  const cli = values.cli
  check(cli && isAbsolute(cli) && basename(cli) === 'codex.exe', 'pass the installed desktop CLI path')
  const id = values['thread-id'] ?? null
  check((id === null) === (values.repo === undefined), 'supply both --thread-id and --repo, or neither')
  if (id !== null) check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id), 'invalid thread UUID')
  const repo = values.repo ? realpathSync(values.repo) : null
  check(id === null || (repo && values.repo && isAbsolute(values.repo)), 'expected authorized absolute project path')
  const dir = newRun(id ? 'selected' : 'empty')
  const env = { ...process.env }
  if (!id) {
    env.CODEX_HOME = join(dir, 'empty-home')
    mkdirSync(env.CODEX_HOME)
  }
  const options = { env, windowsHide: true, cwd: root }
  const version = execFileSync(cli, ['--version'], { ...options, timeout: 10000, stdio: 'pipe' }).toString().trim()
  check(['codex-cli 0.177.4', 'codex-cli 0.178.0-alpha.5'].includes(version), 'CLI changed: regenerate and review its schema first')
  const schema = schemaCheck(version)
  const server = spawn(cli, ['app-server', '--stdio'], options)
  const client = new HistoryProbe(server.stdout, server.stdin, id)
  let stderrBytes = 0
  server.stderr.on('data', buf => { stderrBytes += buf.length })
  server.on('error', () => client.stop('spawn failed'))
  const closed = once(server, 'close').catch(() => [null])
  const evidence = { createdAt: new Date().toISOString(), version, schema,
    mode: id ? 'selected' : 'isolated-negative', methods: client.methods }
  let result
  try {
    await client.initialize()
    result = id && repo ? await selected(client, id, repo, dir) : await negative(client)
  } catch (e) {
    if (e instanceof RpcError) result = { code: e.code, realThreadVerified: false }
    throw e
  } finally {
    server.stdin.end()
    const timer = AbortSignal.timeout(10000)
    const deadline = new Promise<[null]>(resolve => timer.addEventListener('abort', () => resolve([null])))
    const [exitCode] = await Promise.race([closed, deadline])
    if (exitCode === null) {
      // Disconnect our own stdio transport. Never terminate a desktop session.
      server.stdout.destroy()
      server.stderr.destroy()
      server.unref()
    }
    save(join(dir, 'protocol.json'), { ...evidence, exitCode, stderrBytes, result: result ?? null })
    console.log(JSON.stringify({ directory: basename(dir), ...evidence, exitCode, stderrBytes, result }))
    if (exitCode !== 0) process.exitCode = 1
  }
}

main().catch(error => {
  const safe = error instanceof Error && error.constructor === Error && !('code' in error)
    && !error.message.includes('\n')
  console.error(error instanceof RpcError || safe ? error.message : 'Probe failed. Check CLI, schema and access.')
  process.exitCode = 1
})
