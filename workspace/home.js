const get = id => document.getElementById(id)
const nav=get('projects'), rows=get('threads'), status=get('status'), filter=get('search')
const reload=get('reload'), more=get('more')
const all=':all', misc=':misc'
const threads=new Map()
let selected=all, pending=false, launching=false, sessionKey='', next=null, error=''
const projectKey = path => path ? (/^(?:[a-z]:|\\)/i.test(path)?path.toLowerCase():path) : misc
const folder = path => path ? (path.replace(/[\\/]+$/,'').split(/[\\/]/).at(-1) || path) : '其他对话'
const date=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric'})
const node=(tag,text,cls)=>{
  const el=document.createElement(tag)
  if(text) el.textContent=text
  if(cls) el.className=cls
  return el
}
function icon(isAll){
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path')
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none')
  path.setAttribute('d',isAll?'M4 5h16v12H9l-5 3z M8 9h8 M8 13h5':'M3 6h7l2 3h9v10H3z')
  svg.append(path);return svg
}
function makeProject(key,label,count,path) {
  const button=node('button',null,'project')
  button.type='button';button.dataset.key=key
  button.setAttribute('aria-current',String(key===selected))
  if(path) button.title=path
  button.append(icon(key===all),node('span',label),node('span',String(count)))
  return button
}
function render(){
  const projects=new Map()
  for(const t of threads.values()){
    const key=projectKey(t.workspace)
    if(!projects.has(key)) projects.set(key,{name:folder(t.workspace),workspace:t.workspace,threads:[]})
    projects.get(key).threads.push(t)
  }
  const scoped=projects.get(selected)
  if(!scoped) selected=all
  get('heading').textContent=scoped?.name ?? '最近对话'
  get('subheading').textContent=scoped?.workspace ?? '点击对话，直接在 Codex 中打开原会话。'
  const active=document.activeElement?.dataset.key
  nav.replaceChildren(makeProject(all,'最近对话',threads.size),
    ...Array.from(projects,([key,p])=>makeProject(key,p.name,p.threads.length,p.workspace)))
  if(active) Array.from(nav.children).find(el=>el.dataset.key===active)?.focus({preventScroll:true})
  const count=get('project-count')
  const known=projects.size-(projects.has(misc)?1:0)
  count.textContent=known+' 个';count.hidden=!known
  const query=filter.value.trim().toLowerCase()
  const view=(selected===all ? Array.from(threads.values()) : scoped.threads)
    .filter(t=>!query || (t.name || '未命名对话').toLowerCase().includes(query) ||
      folder(t.workspace).toLowerCase().includes(query))
  rows.replaceChildren(...view.map(t=>{
    const li=node('li'), a=node('a',null,'thread'), title=node('div'), when=node('time')
    a.href='codex://threads/'+t.id
    a.dataset.id=t.id
    const name=t.name || '未命名对话'
    a.setAttribute('aria-label',name+'，在 Codex 打开')
    title.append(node('strong',name))
    if(selected===all) title.append(node('small',folder(t.workspace)))
    if(Number.isSafeInteger(t.updatedAt)){
      const d=new Date(t.updatedAt*1000)
      if(Number.isFinite(d.valueOf())){
        when.dateTime=d.toISOString();when.textContent=date.format(d)
      }
    }
    const handoff=node('a','交给 Dot','handoff')
    handoff.href='/dot?source='+encodeURIComponent(t.id)
    handoff.setAttribute('aria-label',name+'，创建 Dot 本地交接')
    a.append(title,when,node('span','打开 ↗','open'));li.append(a,handoff);return li
  }))
  get('result-count').textContent=view.length+' 个对话'
  status.textContent=error || (pending && !threads.size?'正在读取当前账号的本机对话…':
    !view.length ? (query?'没有匹配的对话。'+(next?'还可以加载更早的对话。':''):'未找到本机对话。打开 Codex 后可回来刷新。') : '')
  status.classList.toggle('error',Boolean(error))
  status.hidden=!status.textContent
  get('pagination').hidden=!next
  reload.disabled=pending;more.disabled=pending
  more.textContent=pending?'正在加载…':'加载更早的对话'
}
async function load(reset){
  if(pending) return
  pending=true;error='';render()
  try{
    const session=await fetch('/api/desktop',{cache:'no-store',redirect:'error'})
    if(!session.ok) throw new Error('无法连接本地工作台。')
    const {requestKey}=await session.json();sessionKey=requestKey
    const response=await fetch('/api/codex/catalog',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-DotCode-Session':requestKey},body:JSON.stringify({cursor:reset?null:next})})
    const model=await response.json()
    if(!response.ok) throw new Error(model.error || '无法读取本机 Codex。')
    if(reset) threads.clear()
    for(const t of model.threads){
      if(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(t.id)) threads.set(t.id,t)
    }
    next=model.nextCursor
  }catch(cause){error=(cause instanceof Error?cause.message:'无法读取本机 Codex。')+' 可点「刷新」重试。'}
  finally{pending=false;render()}
}
nav.addEventListener('click',event=>{
  const button=event.target.closest('button[data-key]')
  if(!button) return
  selected=button.dataset.key;filter.value='';render()
})
rows.addEventListener('click',async event=>{
  const link=event.target.closest('a[data-id]')
  if(!link || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if(launching || pending) return
  launching=true
  const notice=get('launch-status')
  notice.hidden=false;notice.classList.remove('error');notice.textContent='正在打开 Codex…'
  try{
    const result=await fetch('/api/codex/open',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-DotCode-Session':sessionKey},body:JSON.stringify({id:link.dataset.id})})
    const state=await result.json()
    if(!result.ok) throw new Error(state.error)
    notice.textContent='已交给 Codex 打开。'
  }catch(cause){
    notice.classList.add('error');notice.textContent=(cause instanceof Error ? cause.message : '无法打开 Codex。')+' '
    const fallback=node('a','尝试用浏览器打开','open')
    fallback.href=link.href
    notice.append(fallback)
  }finally{launching=false}
})
filter.addEventListener('input',render)
reload.addEventListener('click',()=>load(true))
more.addEventListener('click',()=>load(false))
load(true)
