import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '../phase-0/local.mts'

export function desktopKey() {
  const hash=createHash('sha256').update(root.toLowerCase())
  for(const file of ['scripts/workspace/server.mts','scripts/workspace/dot-inbox.mts','scripts/workspace/codex-bridge.mts',
    'scripts/phase-0/protocol.mts','scripts/phase-2/task.mts']) hash.update(readFileSync(join(root,file)))
  return hash.digest('hex')
}