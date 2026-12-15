const $ = id => document.getElementById(id)
const storageKey = 'dotcode.active.task'
const stored = () => { try { return localStorage.getItem(storageKey) } catch { return null } }
const remember = id => { try { localStorage.setItem(storageKey,id) } catch {} }
const buttons = new Map()
let active = null, generation = 0
const message = text => { $('status').textContent = text }
async function data(path) {
  const r = await fetch(path,{cache:'no-store',redirect:'error'})
  if (!r.ok) throw new Error('local read failed')
  return r.json()
}
async function select(id) {
  const sequence = ++generation
  active = null
  $('body').hidden = true
  $('copy-fallback').hidden = true
  $('title').textContent = id
  $('goal').textContent = '正在载入检查点…'
  message('')
  for (const [key,button] of buttons) button.setAttribute('aria-current',key === id ? 'true' : 'false')
  try {
    const model = await data('/api/task?id=' + encodeURIComponent(id))
    if (sequence !== generation || model.taskId !== id) return
    active = model
    remember(id)
    $('marker').textContent = 'DOT / CHECKPOINT ' + model.revision
    $('goal').textContent = model.goal
    $('next').textContent = model.next
    $('repository').textContent = model.repository
    $('branch').textContent = model.git.branch || '分离的 HEAD'
    $('head').textContent = model.git.head.slice(0,12)
    $('time').textContent = new Date(model.writtenAt).toLocaleString()
    $('body').hidden = false
  } catch { if(sequence === generation) $('goal').textContent = '检查点未能读取。可刷新后重试。' }
}
async function load() {
  const sequence = ++generation
  try {
    const list = await data('/api/tasks')
    if (sequence !== generation) return
    buttons.clear()
    $('tasks').replaceChildren()
    if (!list.length) {
      ++generation
      active = null
      $('body').hidden = true
      $('title').textContent = '还没有任务'
      $('goal').textContent = '先在 DotCode 命令行新建一个本地任务，再刷新。'
      return
    }
    for (const row of list) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = row.id
      const caption = document.createElement('small')
      caption.textContent = row.goal
      button.append(caption)
      button.addEventListener('click',() => select(row.id))
      buttons.set(row.id,button)
      $('tasks').append(button)
    }
    await select(buttons.has(stored()) ? stored() : list[0].id)
  } catch { if (sequence === generation) message('没能读取本地任务。请检查 DotCode 是否仍在运行。') }
}
$('refresh').addEventListener('click',load)
$('resume').addEventListener('click',async () => {
  if (!active) return
  const m = active
  try {
    await navigator.clipboard.writeText(m.continuation)
    if (active === m) message('已复制 ' + m.taskId + ' 的续做指令。')
  } catch {
    if (active !== m) return
    const field = $('copy-fallback')
    field.value = m.continuation
    field.hidden = false
    field.focus()
    field.select()
    message('请手动复制已选中的指令。')
  }
})
document.addEventListener('dotcode:created',event=>{remember(event.detail.id);void load()})
load()
