import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { summarizeStatus } from '../scripts/phase-1/git-snapshot.mts'

test('status: count index and worktree separately, keep conflicts separate and never report filenames', () => {
  const bytes = Buffer.from('A  new\0 M changed-file\0MM tracked\0?? 中文\n文件\0UU conflict\0')
  const result = summarizeStatus(bytes)
  assert.deepEqual([result.staged, result.unstaged, result.untracked, result.conflicts], [2, 2, 1, 1])
  assert.match(result.statusSha256, /^[a-f0-9]{64}$/)
  assert.deepEqual(Object.keys(result).sort(), ['conflicts', 'staged', 'statusSha256', 'unstaged', 'untracked'])
  assert.notEqual(result.statusSha256, summarizeStatus(Buffer.from('?? alternate\0')).statusSha256)
})

test('status: reject truncated, malformed, and unexpected rename records', () => {
  for (const sample of [' M truncated', '!! ignored\0', 'R  after\0before\0', '\0', '   empty\0']) {
    assert.throws(() => summarizeStatus(Buffer.from(sample)))
  }
  assert.throws(() => summarizeStatus(Buffer.from([0xff, 0])))
  assert.equal(summarizeStatus(Buffer.alloc(0)).untracked, 0)
})
