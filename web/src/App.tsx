import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight, Bookmark, Folder, Info, Menu, MessageSquare, Plus, SquarePen, X,
} from 'lucide-react'
import { api } from './api'
import type { CodexThread, ConversationSummary, TaskRow } from './types'
import { errorText, folder, go, seen, usePoll, useRoute, useToast } from './util'
import { Sessions } from './views/Sessions'
import { Handoff } from './views/Handoff'
import { NewTaskDialog, Tasks } from './views/Tasks'
import { About } from './views/About'

type Notify = (text: string, tone?: 'ok' | 'error') => void
const NotifyContext = createContext<Notify>(() => {})
export const useNotify = () => useContext(NotifyContext)

export const ALL_PROJECTS = ':all'
export const projectKey = (w: string | null) => (w ? w.toLowerCase() : ':misc')

export interface Inbox {
  list: ConversationSummary[] | null
  error: string
  refresh: () => Promise<void>
}

export interface Catalog {
  threads: CodexThread[]
  cursor: string | null
  loading: boolean
  loaded: boolean
  error: string
  load: (reset: boolean) => Promise<void>
}

export function App() {
  const route = useRoute()
  const { toast, show } = useToast()
  const [about, setAbout] = useState(false)
  const [creatingTask, setCreatingTask] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [project, setProject] = useState(ALL_PROJECTS)

  // Dot conversations
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null)
  const [convError, setConvError] = useState('')
  const refreshConversations = useCallback(async () => {
    try { setConversations(await api.conversations()); setConvError('') }
    catch { setConvError('没有读到交接对话。DotCode 仍在运行吗？') }
  }, [])
  useEffect(() => { void refreshConversations() }, [refreshConversations])
  usePoll(refreshConversations, 3000)

  // Local Codex catalog
  const [threads, setThreads] = useState<CodexThread[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [catLoading, setCatLoading] = useState(false)
  const [catLoaded, setCatLoaded] = useState(false)
  const [catError, setCatError] = useState('')
  const loadCatalog = useCallback(async (reset: boolean) => {
    setCatLoading(true); setCatError('')
    try {
      const page = await api.codexPage(reset ? null : cursor)
      setThreads(prev => {
        const map = new Map(reset ? [] : prev.map(t => [t.id, t]))
        for (const t of page.threads) map.set(t.id, t)
        return [...map.values()]
      })
      setCursor(page.nextCursor)
      setCatLoaded(true)
    } catch (e) { setCatError(errorText(e, '没有读到本机 Codex 会话。')) }
    finally { setCatLoading(false) }
  }, [cursor])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loadCatalog(true) }, [])

  // Local tasks
  const [tasks, setTasks] = useState<TaskRow[] | null>(null)
  const refreshTasks = useCallback(async () => {
    try { setTasks(await api.tasks()) } catch {}
  }, [])
  useEffect(() => { void refreshTasks() }, [refreshTasks])

  const projects = useMemo(() => {
    const map = new Map<string, { name: string; path: string | null; count: number }>()
    for (const t of threads) {
      const k = projectKey(t.workspace)
      const p = map.get(k) ?? { name: folder(t.workspace), path: t.workspace, count: 0 }
      p.count++; map.set(k, p)
    }
    return [...map].sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name, 'zh-CN'))
  }, [threads])

  const unread = (conversations ?? []).filter(
    c => c.lastDotSeq > seen(c.id) && !(route.tab === 'handoff' && route.id === c.id),
  ).length
  useEffect(() => { document.title = (unread ? `(${unread}) ` : '') + 'DotCode' }, [unread])

  async function startBlankChat() {
    try {
      const c = await api.startConversation(null, null)
      await refreshConversations()
      setDrawerOpen(false)
      go('handoff', c.id)
    } catch (e) { show(errorText(e, '没能新建对话。'), 'error') }
  }

  async function wakeLocalDot() {
    try {
      await api.openLocalDot()
      show('已唤起本机 ChatGPT 桌面版 Dot')
    } catch (e) {
      show(errorText(e, '未能唤起本机 ChatGPT 桌面版。'), 'error')
    }
  }

  const inbox: Inbox = { list: conversations, error: convError, refresh: refreshConversations }
  const catalog: Catalog = { threads, cursor, loading: catLoading, loaded: catLoaded, error: catError, load: loadCatalog }

  return (
    <NotifyContext.Provider value={show}>
      <div className="shell">
        {drawerOpen && <div className="backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}
        <aside className={'sidebar' + (drawerOpen ? ' open' : '')} aria-label="导航侧边栏">
          <div className="side-top">
            <a className="brand" href="#/sessions" onClick={() => { setProject(ALL_PROJECTS); setDrawerOpen(false) }}>
              <span className="brand-dot" aria-hidden="true" />DotCode
            </a>
            <div className="side-top-actions">
              <button className="icon-btn" type="button" onClick={startBlankChat} title="新建 Dot 对话" aria-label="新建 Dot 对话">
                <SquarePen size={17} />
              </button>
              <button className="icon-btn mobile-only" type="button" onClick={() => setDrawerOpen(false)} aria-label="收起侧栏">
                <X size={17} />
              </button>
            </div>
          </div>

          <div className="side-scroll">
            <div className="side-section">
              <div className="side-heading">
                <span>Dot 交接对话</span>
                {unread > 0 && <span className="badge" aria-label={`${unread} 个新回复`}>{unread}</span>}
              </div>
              {conversations && conversations.length > 0 ? (
                <ul className="nav-list">
                  {conversations.map(c => {
                    const active = route.tab === 'handoff' && route.id === c.id
                    const hasUnread = c.lastDotSeq > seen(c.id) && !active
                    return (
                      <li key={c.id}>
                        <button type="button" className={'nav-item' + (active ? ' active' : '')}
                          onClick={() => { setDrawerOpen(false); go('handoff', c.id) }}>
                          <MessageSquare size={15} className="nav-icon" aria-hidden="true" />
                          <span className="nav-label">{c.title}</span>
                          {hasUnread && <span className="unread" title="有新回复" aria-label="有新回复" />}
                          {!hasUnread && c.pending > 0 && <span className="pending-dot" title="待 Dot 处理" aria-label="待 Dot 处理" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="side-empty">在右侧选一个 Codex 会话点「交给 Dot」开始</p>
              )}
            </div>

            <div className="side-section">
              <div className="side-heading">
                <span>Codex 项目</span>
                {projects.length > 0 && <span className="side-count">{projects.length}</span>}
              </div>
              <ul className="nav-list">
                <li>
                  <button type="button"
                    className={'nav-item' + (route.tab === 'sessions' && project === ALL_PROJECTS ? ' active' : '')}
                    onClick={() => { setProject(ALL_PROJECTS); setDrawerOpen(false); go('sessions') }}>
                    <Folder size={15} className="nav-icon" aria-hidden="true" />
                    <span className="nav-label">最近对话</span>
                    <span className="nav-count">{threads.length}</span>
                  </button>
                </li>
                {projects.map(([k, p]) => (
                  <li key={k}>
                    <button type="button"
                      className={'nav-item' + (route.tab === 'sessions' && project === k ? ' active' : '')}
                      title={p.path ?? undefined}
                      onClick={() => { setProject(k); setDrawerOpen(false); go('sessions') }}>
                      <Folder size={15} className="nav-icon" aria-hidden="true" />
                      <span className="nav-label">{p.name}</span>
                      <span className="nav-count">{p.count}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            <div className="side-section">
              <div className="side-heading">
                <span>任务检查点</span>
                <button className="icon-btn tiny" type="button" onClick={() => setCreatingTask(true)} title="新建任务检查点" aria-label="新建任务检查点">
                  <Plus size={14} />
                </button>
              </div>
              {tasks && tasks.length > 0 ? (
                <ul className="nav-list">
                  {tasks.map(t => {
                    const active = route.tab === 'tasks' && route.id === t.id
                    return (
                      <li key={t.id}>
                        <button type="button" className={'nav-item' + (active ? ' active' : '')}
                          onClick={() => { setDrawerOpen(false); go('tasks', t.id) }}>
                          <Bookmark size={14} className="nav-icon" aria-hidden="true" />
                          <span className="nav-label mono">{t.id}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="side-empty">点右上角 + 新建检查点</p>
              )}
            </div>
          </div>

          <div className="side-foot">
            <button type="button" className="foot-btn" onClick={wakeLocalDot}>
              <ArrowUpRight size={15} />唤起本机 ChatGPT Dot
            </button>
            <button type="button" className="icon-btn" onClick={() => setAbout(true)} title="使用说明与边界" aria-label="使用说明与边界">
              <Info size={16} />
            </button>
          </div>
        </aside>

        <div className="main-area">
          <button className="mobile-menu icon-btn" type="button" onClick={() => setDrawerOpen(true)} aria-label="打开侧边栏">
            <Menu size={18} />
          </button>
          {route.tab === 'sessions' && (
            <Sessions inbox={inbox} catalog={catalog} project={project} projects={projects} />
          )}
          {route.tab === 'handoff' && (
            <Handoff inbox={inbox} id={route.id} onWakeDot={wakeLocalDot} onNewChat={startBlankChat} />
          )}
          {route.tab === 'tasks' && (
            <Tasks id={route.id} tasks={tasks} onRefresh={refreshTasks} onNewTask={() => setCreatingTask(true)} onWakeDot={wakeLocalDot} />
          )}
        </div>

        {toast && <div key={toast.n} className={'toast ' + toast.tone} role="status">{toast.text}</div>}
        <About open={about} onClose={() => setAbout(false)} />
        {creatingTask && (
          <NewTaskDialog
            onClose={() => setCreatingTask(false)}
            onCreated={id => {
              setCreatingTask(false)
              show('任务已保存')
              void refreshTasks()
              setDrawerOpen(false)
              go('tasks', id)
            }}
          />
        )}
      </div>
    </NotifyContext.Provider>
  )
}
