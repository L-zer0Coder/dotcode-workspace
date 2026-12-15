import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUp, ArrowUpRight, ChevronDown, ChevronRight, Copy, FolderGit2, GitBranch, Plus, RotateCw,
} from 'lucide-react'
import { api } from '../api'
import type { Inbox } from '../App'
import { useNotify } from '../App'
import type { Conversation, HandoffContext, Message } from '../types'
import { clockTime, copyText, errorText, folder, go, markSeen, usePoll } from '../util'
import { Markdown } from '../components/Markdown'

const LIMIT = 4000

interface Props {
  inbox: Inbox
  id: string | null
  onWakeDot: () => void
  onNewChat: () => void
}

export function Handoff({ inbox, id, onWakeDot, onNewChat }: Props) {
  if (!id) {
    return (
      <section className="pane" aria-label="Dot 对话">
        <div className="empty center-empty">
          <p className="empty-title">在 DotCode 中与 Dot 继续开发</p>
          <p>从左侧选择一个已有 Dot 对话，或在 Codex 项目里点「交给 Dot」自动打包上下文。</p>
          <div className="empty-actions">
            <button className="btn primary" type="button" onClick={() => go('sessions')}>浏览 Codex 项目</button>
            <button className="btn" type="button" onClick={onNewChat}><Plus size={15} />新建空白对话</button>
          </div>
        </div>
      </section>
    )
  }
  return <Thread key={id} id={id} inbox={inbox} onWakeDot={onWakeDot} />
}

function Thread({ id, inbox, onWakeDot }: { id: string; inbox: Inbox; onWakeDot: () => void }) {
  const notify = useNotify()
  const [convo, setConvo] = useState<Conversation | null>(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshingCtx, setRefreshingCtx] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const load = useCallback(async () => {
    try {
      const c = await api.conversation(id)
      setConvo(prev => (prev && JSON.stringify(prev) === JSON.stringify(c) ? prev : c))
      markSeen(id, c.lastDotSeq)
      setError('')
    } catch (e) { setError(errorText(e, '没有读到这个对话。')) }
  }, [id])
  useEffect(() => { void load() }, [load])
  usePoll(load, 3000)

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [convo?.messages.length])

  async function copyInstruction(c = convo) {
    if (!c) return
    if (await copyText(c.instruction)) {
      notify('已复制交接指令，粘贴到已登录的 ChatGPT Dot 发送即可')
    } else {
      notify('没能复制到剪贴板，请重试。', 'error')
    }
  }

  async function refreshContext() {
    if (!convo || convo.legacy || refreshingCtx) return
    setRefreshingCtx(true)
    try {
      const ctx = await api.refreshContext(convo.id)
      setConvo(prev => (prev ? { ...prev, context: ctx, workspace: ctx.workspace } : prev))
      notify('已刷新项目与 Git 状态快照')
    } catch (e) { notify(errorText(e, '没能刷新项目状态。'), 'error') }
    finally { setRefreshingCtx(false) }
  }

  async function send(text: string) {
    const body = text.trim()
    if (!body || !convo || sending) return
    const followUp = convo.lastDotSeq > 0
    setSending(true)
    try {
      await api.send(convo.id, body)
      setDraft('')
      stick.current = true
      const copied = await copyText(convo.instruction)
      if (followUp) {
        notify(copied ? '已保存（指令已复制）。在当前 Dot 对话说「继续」即可' : '已保存，在当前 Dot 对话说「继续」即可')
      } else {
        notify(copied ? '已保存并复制交接指令，请到已登录的 ChatGPT Dot 粘贴发送' : '已保存，请点右上角「复制指令」', copied ? 'ok' : 'error')
      }
      await load()
      void inbox.refresh()
    } catch (e) { notify(errorText(e, '消息没有保存。'), 'error') }
    finally { setSending(false) }
  }

  if (error && !convo) {
    return (
      <section className="pane">
        <div className="empty center-empty">
          <p>{error}</p>
          <button className="btn" type="button" onClick={() => go('sessions')}>返回 Codex 项目</button>
        </div>
      </section>
    )
  }
  if (!convo) {
    return (
      <section className="pane">
        <div className="scroll"><div className="content-col"><div className="skeleton">{Array.from({ length: 4 }, (_, i) => <span key={i} />)}</div></div></div>
      </section>
    )
  }

  const pending = convo.messages.some(m => m.role === 'user' && !m.read)
  const lastUser = [...convo.messages].reverse().find(m => m.role === 'user')

  return (
    <section className="pane thread" aria-label={convo.title}>
      <header className="main-head compact">
        <div className="head-title">
          <h1>{convo.title}</h1>
          {convo.codexThreadId && !convo.context && (
            <p className="head-sub mono">已关联 Codex 会话 {convo.codexThreadId.slice(0, 8)}…</p>
          )}
        </div>
        <div className="head-actions">
          {!convo.legacy && (
            <button className="btn" type="button" onClick={() => copyInstruction()}>
              <Copy size={14} />复制指令
            </button>
          )}
          <button className="btn ghost" type="button" onClick={onWakeDot} title="唤起本机已登录的 ChatGPT 桌面版 Dot">
            <ArrowUpRight size={14} />本地 Dot
          </button>
        </div>
      </header>

      {convo.context && (
        <ContextBanner
          ctx={convo.context}
          refreshing={refreshingCtx}
          onRefresh={convo.legacy ? undefined : refreshContext}
        />
      )}

      <div className="scroll messages" ref={scroller}
        onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        <div className="chat-col">
          {convo.messages.length === 0 ? (
            <Starter ctx={convo.context} linked={Boolean(convo.codexThreadId)} onPick={setDraft} />
          ) : (
            <ol className="log">
              {convo.messages.map(m => <Bubble key={m.id} m={m} showStatus={m === lastUser} />)}
            </ol>
          )}
        </div>
      </div>

      {pending && !convo.legacy && (
        <div className="handoff-hint" role="status">
          <span className="pulse" aria-hidden="true" />
          <span>
            {convo.lastDotSeq > 0
              ? '待 Dot 读取：指令已复制，在当前 ChatGPT Dot 对话中说「继续」即可。'
              : '待 Dot 读取：交接指令已复制，粘贴到已登录的 ChatGPT Dot 发送即可。'}
          </span>
          <button className="link" type="button" onClick={() => copyInstruction()}>复制指令</button>
          <button className="link" type="button" onClick={onWakeDot}>打开本机 Dot</button>
        </div>
      )}

      {convo.legacy
        ? <p className="readonly-note">这是旧版留言箱的记录，只能查看。需要继续，请在左侧新建对话。</p>
        : <Composer value={draft} onChange={setDraft} onSend={send} sending={sending} />}
    </section>
  )
}

function ContextBanner({ ctx, refreshing, onRefresh }: { ctx: HandoffContext; refreshing: boolean; onRefresh?: () => void }) {
  const notify = useNotify()
  const [open, setOpen] = useState(false)
  const g = ctx.git
  const dirtyParts = g ? [
    g.staged ? `暂存 ${g.staged}` : '',
    g.unstaged ? `未暂存 ${g.unstaged}` : '',
    g.untracked ? `未跟踪 ${g.untracked}` : '',
    g.conflicts ? `冲突 ${g.conflicts}` : '',
  ].filter(Boolean) : []

  return (
    <div className="ctx-wrap">
      <div className="ctx-card">
        <div className="ctx-bar">
          <button type="button" className="ctx-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <FolderGit2 size={15} className="ctx-icon" aria-hidden="true" />
            <span className="ctx-name">{folder(ctx.workspace)}</span>
            {g ? (
              <>
                <span className="pill mono"><GitBranch size={11} aria-hidden="true" />{g.branch ?? '分离 HEAD'}</span>
                <span className="pill mono">{g.headShort}</span>
                <span className={'pill ' + (g.clean ? 'ok' : 'warn')}>
                  {g.clean ? '工作区干净' : dirtyParts.join(' · ')}
                </span>
              </>
            ) : (
              <span className="pill">{ctx.gitNote ?? '无 Git 信息'}</span>
            )}
            <span className="ctx-hint">已打包给 Dot</span>
          </button>
          {onRefresh && (
            <button className="icon-btn tiny" type="button" onClick={onRefresh} disabled={refreshing}
              title="重新读取项目与 Git 状态" aria-label="重新读取项目与 Git 状态">
              <RotateCw size={14} className={refreshing ? 'spin' : undefined} />
            </button>
          )}
        </div>

        {open && (
          <div className="ctx-body">
            <dl className="ctx-grid">
              {ctx.workspace && (
                <div>
                  <dt>项目目录</dt>
                  <dd className="mono">
                    {ctx.workspace}
                    <button className="link copy-mini" type="button"
                      onClick={async () => { if (await copyText(ctx.workspace!)) notify('已复制项目路径') }}>复制</button>
                  </dd>
                </div>
              )}
              {ctx.codexThreadId && (
                <div><dt>Codex 线程</dt><dd className="mono">{ctx.codexThreadId}</dd></div>
              )}
              <div><dt>快照时间</dt><dd>{clockTime(ctx.capturedAt)}</dd></div>
            </dl>
            {g && g.changedFiles.length > 0 && (
              <div className="ctx-block">
                <h4>未提交改动（{g.changedFiles.length}{g.changedFilesTruncated ? '+' : ''}）</h4>
                <ul className="ctx-files mono">
                  {g.changedFiles.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              </div>
            )}
            {g && g.recentCommits.length > 0 && (
              <div className="ctx-block">
                <h4>最近提交</h4>
                <ul className="ctx-commits mono">
                  {g.recentCommits.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const statusSteps = (m: Message) => [true, m.read, m.answered]
const statusText = (m: Message) => m.answered ? 'Dot 已回复' : m.read ? 'Dot 已读取，正在处理' : '等待 Dot 读取'

function Bubble({ m, showStatus }: { m: Message; showStatus: boolean }) {
  if (m.role === 'dot') return (
    <li className="msg dot">
      <span className="avatar" aria-hidden="true" />
      <div className="msg-body">
        <div className="msg-name">Dot <time>{clockTime(m.createdAt)}</time></div>
        <Markdown text={m.text} />
      </div>
    </li>
  )
  return (
    <li className="msg user">
      <div className="bubble">{m.text}</div>
      <div className="msg-foot">
        <time>{clockTime(m.createdAt)}</time>
        {showStatus && (
          <span className="status" title={statusText(m)}>
            <span className="steps" aria-hidden="true">{statusSteps(m).map((on, i) => <i key={i} className={on ? 'on' : ''} />)}</span>
            {statusText(m)}
          </span>
        )}
      </div>
    </li>
  )
}

function Starter({ ctx, linked, onPick }: { ctx: HandoffContext | null; linked: boolean; onPick: (t: string) => void }) {
  const name = ctx?.workspace ? folder(ctx.workspace) : '该项目'
  const ideas = linked
    ? [
        `请核对 ${name} 当前分支和未提交改动，接着完成这个 Codex 会话剩下的任务。`,
        `先总结 ${name} 最近提交和当前修改进度，列出最具体的下一步计划。`,
        `先在 ${name} 运行本机测试，告诉我有没有失败项并直接修复。`,
      ]
    : ['帮我检查当前项目的 Git 状态和未提交修改。', '读一下 README，告诉我怎么在本机运行和测试。']
  return (
    <div className="starter">
      <p className="starter-title">{linked ? `准备让 Dot 接手「${name}」` : '想让 Dot 做什么？'}</p>
      <p className="starter-sub">
        {linked
          ? '项目目录、Git 分支与改动摘要已自动打包。写下指令按 Enter 发送后，把自动复制的交接指令贴到已登录的 ChatGPT Dot 即可开始。'
          : '写下要求按 Enter 发送。DotCode 会自动复制交接指令，粘贴到已登录的 ChatGPT Dot 一次即可，后续同对话只需说「继续」。'}
      </p>
      <div className="ideas">{ideas.map(t => <button key={t} type="button" className="idea" onClick={() => onPick(t)}>{t}</button>)}</div>
    </div>
  )
}

function Composer({ value, onChange, onSend, sending }: { value: string; onChange: (v: string) => void; onSend: (v: string) => void; sending: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [value])
  useEffect(() => { area.current?.focus() }, [])
  const over = value.length > LIMIT
  const empty = !value.trim()
  return (
    <form className="composer" onSubmit={e => { e.preventDefault(); if (!over) onSend(value) }}>
      <div className={'composer-box' + (over ? ' over' : '')}>
        <textarea ref={area} rows={1} value={value} placeholder="给 Dot 发消息…" aria-label="给 Dot 发消息"
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (!over) onSend(value)
            }
          }} />
        <button className="send" type="submit" disabled={empty || over || sending} aria-label="发送并复制交接指令" title="发送（Enter）">
          <ArrowUp size={18} strokeWidth={2.4} />
        </button>
      </div>
      <p className="composer-hint">
        {over ? <span className="error-text">超出 {value.length - LIMIT} 字，请精简到 {LIMIT} 字以内</span>
          : <>Enter 发送，Shift+Enter 换行 · 发送后自动复制交接指令，首次粘贴给 ChatGPT Dot 即可{value.length > LIMIT * 0.8 && ` · ${value.length}/${LIMIT}`}</>}
      </p>
    </form>
  )
}
