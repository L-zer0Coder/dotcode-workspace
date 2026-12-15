import { useMemo, useState } from 'react'
import { ArrowUpRight, MessageSquareShare, RotateCw, Search } from 'lucide-react'
import { api } from '../api'
import type { CodexThread } from '../types'
import type { Catalog, Inbox } from '../App'
import { ALL_PROJECTS, projectKey, useNotify } from '../App'
import { bucket, errorText, folder, go, when } from '../util'

interface Props {
  inbox: Inbox
  catalog: Catalog
  project: string
  projects: [string, { name: string; path: string | null; count: number }][]
}

export function Sessions({ inbox, catalog, project, projects }: Props) {
  const notify = useNotify()
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const currentProject = useMemo(
    () => projects.find(([k]) => k === project)?.[1] ?? null,
    [projects, project],
  )

  const handed = useMemo(
    () => new Map((inbox.list ?? []).filter(c => c.codexThreadId).map(c => [c.codexThreadId!, c.id])),
    [inbox.list],
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.threads
      .filter(t => project === ALL_PROJECTS || projectKey(t.workspace) === project)
      .filter(t => !q || (t.name ?? '未命名会话').toLowerCase().includes(q) || folder(t.workspace).toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [catalog.threads, project, query])

  const groups = useMemo(() => {
    const out: [string, CodexThread[]][] = []
    for (const t of visible) {
      const label = bucket(t.updatedAt)
      if (out.at(-1)?.[0] !== label) out.push([label, []])
      out.at(-1)![1].push(t)
    }
    return out
  }, [visible])

  async function handOff(t: CodexThread) {
    setBusyId(t.id)
    try {
      const c = await api.startConversation(t.id, t.name)
      await inbox.refresh()
      go('handoff', c.id)
    } catch (e) { notify(errorText(e, '没能创建交接对话。'), 'error') }
    finally { setBusyId(null) }
  }

  async function openInCodex(t: CodexThread) {
    try { await api.openInCodex(t.id); notify('已在桌面 Codex 中打开') }
    catch (e) { notify(errorText(e, 'Codex 没有打开。'), 'error') }
  }

  return (
    <section className="pane" aria-label="Codex 会话">
      <header className="main-head">
        <div className="head-title">
          <h1>{currentProject?.name ?? '最近对话'}</h1>
          <p className="head-sub">
            {currentProject?.path ?? '选择一个本机 Codex 会话，点「交给 Dot」自动打包项目与 Git 上下文继续开发。'}
          </p>
        </div>
        <button className="btn" type="button" onClick={() => catalog.load(true)} disabled={catalog.loading}>
          <RotateCw size={14} className={catalog.loading ? 'spin' : undefined} />刷新
        </button>
      </header>

      <div className="subbar">
        <label className="search">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="搜索会话名称或项目" value={query} onChange={e => setQuery(e.target.value)} aria-label="搜索会话名称或项目" />
        </label>
        <span className="result-count">{visible.length} 个会话</span>
      </div>

      <div className="scroll">
        <div className="content-col">
          {catalog.error && (
            <p className="notice error">
              {catalog.error} <button className="link" type="button" onClick={() => catalog.load(true)}>重试</button>
            </p>
          )}
          {!catalog.loaded && catalog.loading && (
            <div className="skeleton" aria-label="正在读取会话">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>
          )}
          {catalog.loaded && !visible.length && (
            <div className="empty">
              <p className="empty-title">{query || project !== ALL_PROJECTS ? '没有匹配的会话' : '还没有本机 Codex 会话'}</p>
              <p>打开桌面版 Codex 后可以点右上角刷新，或直接点左侧新建空白 Dot 对话。</p>
              {catalog.cursor && <button className="btn" type="button" onClick={() => catalog.load(false)}>加载更早的会话</button>}
            </div>
          )}
          {groups.map(([label, list]) => (
            <div key={label} className="group">
              <h3 className="group-label">{label}</h3>
              <ul className="session-list">
                {list.map(t => {
                  const linked = handed.has(t.id)
                  const loading = busyId === t.id
                  return (
                    <li key={t.id} className="session-row">
                      <div className="session-info">
                        <div className="session-title">{t.name ?? '未命名会话'}</div>
                        <div className="session-meta">
                          {project === ALL_PROJECTS && <span className="pill">{folder(t.workspace)}</span>}
                          {linked && <span className="pill ok">已建交接</span>}
                          <time>{t.updatedAt ? when(t.updatedAt) : ''}</time>
                        </div>
                      </div>
                      <div className="session-actions">
                        <button className={'btn' + (linked ? '' : ' primary')} type="button" disabled={loading} onClick={() => handOff(t)}>
                          <MessageSquareShare size={14} />{loading ? '打包中…' : linked ? '继续对话' : '交给 Dot'}
                        </button>
                        <button className="btn ghost" type="button" onClick={() => openInCodex(t)} title="在桌面 Codex 中打开原会话">
                          <ArrowUpRight size={14} />Codex
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {catalog.loaded && catalog.cursor && visible.length > 0 && (
            <div className="more">
              <button className="btn" type="button" disabled={catalog.loading} onClick={() => catalog.load(false)}>
                {catalog.loading ? '正在加载…' : '加载更早的会话'}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
