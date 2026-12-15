import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { taskId, taskText, resumeLine } from '../scripts/phase-2/task.mts'

test('checkpoint: reject escapes, Windows device names and mutable prompt injection in task ID', () => {
  for (const id of ['../x', 'a/../b', 'con', 'aux', 'lpt9', 'first\nsecond', 'UPPER', 'a?']) {
    assert.throws(() => taskId(id))
    assert.throws(() => resumeLine(id))
  }
  assert.equal(taskId('task-one'), 'task-one')
  assert.match(resumeLine('task-one'), /task-one/)
})

test('checkpoint: accept bounded single-line Chinese context, not controls or oversized fields', () => {
  assert.equal(taskText('补测试', 6), '补测试')
  for (const text of ['a\nb', 'a\rb', '', 'x'.repeat(7), ' 前置空格']) assert.throws(() => taskText(text, 6))
})
