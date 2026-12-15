import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, realpathSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from './protocol.mts'

export const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
export const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

export function localDir(...parts: string[]) {
  let path = root
  for (const part of parts) {
    check(/^[\w.-]+$/.test(part) && part !== '.' && part !== '..', 'invalid directory')
    path = join(path, part)
    try { mkdirSync(path) } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    const stat = lstatSync(path)
    check(stat.isDirectory() && !stat.isSymbolicLink() && realpathSync(path) === path, 'unsafe directory')
  }
  return path
}

export function save(path: string, data: unknown) {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n'
  writeFileSync(path, text, { encoding: 'utf8', flag: 'wx' })
}

export function newRun(kind: string) {
  check(realpathSync(resolve('.')) === root, 'run from the DotCode root')
  return localDir('artifacts', 'phase-0', kind + '-' + randomUUID())
}

export function json(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}
