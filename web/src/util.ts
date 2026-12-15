import { useCallback, useEffect, useRef, useState } from 'react'

export const folder = (path: string | null) =>
  path ? (path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || path) : '其他'

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })
const shortDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' })
const fullDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' })

function startOfDay(d: Date) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).valueOf() }

/** Compact time for lists: 14:05 / 昨天 / 12月3日 / 2025/12/3 */
export function when(input: Date | string | number) {
  const d = typeof input === 'number' ? new Date(input * 1000) : new Date(input)
  if (!Number.isFinite(d.valueOf())) return ''
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000)
  if (days <= 0) return clock.format(d)
  if (days === 1) return '昨天'
  if (d.getFullYear() === new Date().getFullYear()) return shortDate.format(d)
  return fullDate.format(d)
}

export function clockTime(input: string) {
  const d = new Date(input)
  return Number.isFinite(d.valueOf()) ? (when(d) === clock.format(d) ? clock.format(d) : when(d) + ' ' + clock.format(d)) : ''
}

/** ChatGPT-style buckets for a sidebar list. */
export function bucket(seconds: number | null) {
  if (seconds === null) return '更早'
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(seconds * 1000))) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days < 7) return '近 7 天'
  if (days < 30) return '近 30 天'
  return '更早'
}

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch {}
  const area = document.createElement('textarea')
  area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0'
  document.body.append(area); area.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch {}
  area.remove()
  return ok
}

/** Hash routes: #/sessions, #/handoff, #/handoff/<id>, #/tasks, #/tasks/<id> */
export type Route = { tab: 'sessions' | 'handoff' | 'tasks'; id: string | null }
function parse(): Route {
  const [, tab, id] = location.hash.split('/')
  if (tab === 'handoff' || tab === 'tasks') return { tab, id: id ? decodeURIComponent(id) : null }
  if (!location.hash) {
    if (location.pathname === '/dot') return { tab: 'handoff', id: null }
    if (location.pathname === '/tasks') return { tab: 'tasks', id: null }
  }
  return { tab: 'sessions', id: null }
}
export function useRoute() {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => setRoute(parse())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}
export const go = (tab: Route['tab'], id?: string | null) => { location.hash = '/' + tab + (id ? '/' + encodeURIComponent(id) : '') }

/** Poll while the page is visible. Polling only reads local files; it never wakes Dot. */
export function usePoll(fn: () => void, ms: number) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const tick = () => { if (!document.hidden) ref.current() }
    const timer = setInterval(tick, ms)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [ms])
}

const seenKey = (id: string) => 'dotcode.seen.' + id
export const seen = (id: string) => Number(localStorage.getItem(seenKey(id)) || 0)
export const markSeen = (id: string, seq: number) => { try { localStorage.setItem(seenKey(id), String(seq)) } catch {} }

export function useToast() {
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error'; n: number } | null>(null)
  const show = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => setToast(t => ({ text, tone, n: (t?.n ?? 0) + 1 })), [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.tone === 'error' ? 6000 : 3800)
    return () => clearTimeout(timer)
  }, [toast])
  return { toast, show }
}

export const errorText = (e: unknown, fallback: string) => e instanceof Error && e.message ? e.message : fallback
