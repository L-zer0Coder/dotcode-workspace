import { basename, join } from 'node:path'
import { check } from '../phase-0/protocol.mts'
import { newRun, save } from '../phase-0/local.mts'
import { gitSnapshot } from '../phase-1/git-snapshot.mts'
import { getCheckpoint, taskId } from '../phase-2/task.mts'
import { leaseStatus } from '../phase-3/lease.mts'

const [id, ...rest] = process.argv.slice(2)
check(rest.length === 0, 'usage: handback.mts <task-id>')
const checkpoint = getCheckpoint(taskId(id))
const state = gitSnapshot(checkpoint.repository)
check(state.conflicts === 0 && state.staged === 0 && state.unstaged === 0 && state.untracked === 0 &&
  JSON.stringify(state) === JSON.stringify(checkpoint.git) && !leaseStatus(checkpoint.repository).held,
  'handback requires a clean, current checkpoint and a released lease')
const dir = newRun('manual-handback')
const text = [
  '# 继续一个已保存的 DotCode 任务',
  '',
  '下面是本地检查点数据。请先核对授权仓库、分支、HEAD 和当前工作区。',
  '如果不一致就停止，不要覆盖或自动提交任何文件。只使用用户明确选择的 Codex 对话。',
  '',
  '任务：' + checkpoint.taskId,
  '修订：' + checkpoint.revision,
  '分支：' + (state.branch ?? '(detached)'),
  'HEAD：' + state.head,
  '目标：' + checkpoint.goal,
  '下一步：' + checkpoint.next,
  '',
  '用户手动复制后提交。生成本文件不会启动 Codex、发送消息或改仓库。',
  ''
].join('\n')
save(join(dir,'CONTINUE.md'),text)
console.log(JSON.stringify({directory:basename(dir), file:'CONTINUE.md', sent:false}))