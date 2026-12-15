import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Copy, Plus, RotateCw, X } from 'lucide-react'
import { api } from '../api'
import { useNotify } from '../App'
import type { TaskDetail, TaskRow } from '../types'
import { copyText, errorText, go, when } from '../util'

interface Props {
  id: string | null
  tasks: TaskRow[] | null
  onRefresh: () => void
  onNewTask: () => void
  onWakeDot: () => void
}

export function Tasks({ id, tasks, onRefresh, onNewTask, onWakeDot }: Props) {
  if (!id) {
    return (
      <section className="pane" aria-label="任务检查点">
        <header className="main-head">
          <div className="head-title">
            <h1>任务检查点</h1>
            <p className="head-sub">保存仓库、分支、提交和下一步，方便 Dot 或 Codex 从同一位置续做。</p>
          </div>
          <div className="head-actions">
            <button className="btn ghost" type="button" onClick={onRefresh}><RotateCw size={14} />刷新</button>
            <button className="btn primary" type="button" onClick={onNewTask}><Plus size={14} />新建任务</button>
          </div>
        </header>
        <div className="scroll">
          <div className="content-col">
            {tasks && tasks.length > 0 ? (
              <ul className="session-list">
                {tasks.map(t => (
                  <li key={t.id} className="session-row">
                    <div className="session-info">
                      <div className="session-title mono">{t.id}</div>
                      <div className="session-meta"><span>{t.goal}</span></div>
                    </div>
                    <button className="btn" type="button" onClick={() => go('tasks', t.id)}>查看检查点</button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">
                <p className="empty-title">还没有任务检查点</p>
                <p>点右上角「新建任务」绑定一个本地 Git 仓库根目录。</p>
              </div>
            )}
          </div>
        </div>
      </section>
    )
  }
  return <TaskView key={id} id={id} onWakeDot={onWakeDot} />
}

function TaskView({ id, onWakeDot }: { id: string; onWakeDot: () => void }) {
  const notify = useNotify()
  const [task, setTask] = useState<TaskDetail | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    api.task(id).then(t => live && setTask(t), e => live && setError(errorText(e, '检查点没有读到。')))
    return () => { live = false }
  }, [id])

  return (
    <section className="pane" aria-label={'任务 ' + id}>
      <header className="main-head compact">
        <div className="head-title">
          <h1 className="mono">{id}</h1>
          {task && <p className="head-sub">检查点第 {task.revision} 版 · 更新于 {when(task.writtenAt)}</p>}
        </div>
        <div className="head-actions">
          <button className="btn ghost" type="button" onClick={onWakeDot}><ArrowUpRight size={14} />本地 Dot</button>
        </div>
      </header>
      <div className="scroll">
        <div className="chat-col">
          {error && <p className="notice error">{error}</p>}
          {task && (
            <div className="task">
              <p className="task-goal">{task.goal}</p>
              <div className="next-step">
                <span className="label">下一步</span>
                <p>{task.next}</p>
              </div>
              <dl className="facts">
                <div><dt>仓库</dt><dd className="mono">{task.repository}</dd></div>
                <div><dt>分支</dt><dd className="mono">{task.git.branch ?? '分离的 HEAD'}</dd></div>
                <div><dt>提交</dt><dd className="mono">{task.git.head.slice(0, 12)}</dd></div>
                <div><dt>更新</dt><dd>{when(task.writtenAt)}</dd></div>
              </dl>
              <div className="task-actions">
                <button className="btn primary" type="button"
                  onClick={async () => notify(
                    await copyText(task.continuation) ? '已复制续做指令，粘贴到已登录的 ChatGPT Dot 发送即可' : '没能复制，请重试。',
                    'ok',
                  )}>
                  <Copy size={15} />复制续做指令
                </button>
                <button className="btn" type="button" onClick={onWakeDot}>
                  <ArrowUpRight size={15} />打开本机 Dot
                </button>
              </div>
              <p className="hint">Dot 会先核对本机检查点，再从「下一步」开始，不会启动 Work 或 Codex。</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export function NewTaskDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  async function submit(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>
    setBusy(true); setError('')
    try {
      await api.createTask({ id: data.id!, repo: data.repo!, goal: data.goal!, next: data.next! })
      onCreated(data.id!)
    } catch (e) { setError(errorText(e, '任务没有保存。')) }
    finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="new-task-title">
      <form onSubmit={e => { e.preventDefault(); void submit(e.currentTarget) }} autoComplete="off">
        <div className="dialog-head">
          <h2 id="new-task-title">新建任务检查点</h2>
          <button className="icon-btn" type="button" onClick={() => ref.current?.close()} aria-label="关闭"><X size={17} /></button>
        </div>
        <label>任务名<input name="id" required pattern="[a-z][a-z0-9\-]{0,39}" maxLength={40} placeholder="例如 login-redirect" />
          <small>小写字母开头，可用数字和连字符</small></label>
        <label>Git 仓库目录<input name="repo" required maxLength={1024} placeholder="C:\Projects\Demo" /></label>
        <label>目标<input name="goal" required maxLength={240} placeholder="这个任务最终要做成什么" /></label>
        <label>下一步<input name="next" required maxLength={240} placeholder="接手的人第一件事做什么" /></label>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={() => ref.current?.close()}>取消</button>
          <button className="btn primary" type="submit" disabled={busy}>{busy ? '正在保存…' : '保存任务'}</button>
        </div>
      </form>
    </dialog>
  )
}
