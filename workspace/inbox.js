const get = id => document.getElementById(id)
const input=get('body'), message=get('message'), instruction=get('instruction')
const query=new URLSearchParams(window.location.search)
const candidate=query.get('source')
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const source=uuid.test(candidate||'')?candidate:null
get('source').hidden=!source
function status(text){message.textContent=text;message.hidden=!text}
function showDispatch(id){
  instruction.value='请读取 DotCode 本地交接 '+id+'。用当前 Dot 对话处理并把回复写回 DotCode，不要启动 Work 或 Codex。'
  get('dispatch').hidden=false
}
function element(tag,text,className){
  const el=document.createElement(tag)
  if(text) el.textContent=text
  if(className) el.className=className
  return el
}
let showing=false, lastPayload=''
async function show(){
  if(showing) return
  showing=true
  try{
    const response=await fetch('/api/dot/inbox',{cache:'no-store',redirect:'error'})
    if(!response.ok) throw new Error()
    const payload=await response.text()
    const entries=JSON.parse(payload)
    if(payload===lastPayload) return
    lastPayload=payload
    get('entries-status').textContent=entries.length?'':'还没有本地请求。'
    get('entries').replaceChildren(...entries.map(entry=>{
      const card=element('article',null,'card inbox'), info=element('small',entry.reply?'已有回复':'待 Dot 读取','muted')
      const again=element('button','获取交接指令','quiet')
      again.type='button';again.addEventListener('click',()=>{showDispatch(entry.id);instruction.focus()})
      card.append(info,element('p',entry.text,'inbox-body'))
      if(entry.reply) card.append(element('p',entry.reply.text,'inbox-reply'))
      else card.append(again)
      return card
    }))
  }catch{
    lastPayload=''
    get('entries-status').textContent='没有读到本地交接记录，请刷新重试。'
  }finally{showing=false}
}
let busy=false
get('draft').addEventListener('submit',async event=>{
  event.preventDefault()
  if(busy)return
  const button=event.currentTarget.querySelector('button')
  busy=true;button.disabled=true;status('')
  try{
    const res=await fetch('/api/desktop',{cache:'no-store',redirect:'error'})
    if(!res.ok) throw new Error('未能连接本机 DotCode。')
    const {requestKey}=await res.json()
    const response=await fetch('/api/dot/inbox',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-DotCode-Session':requestKey},body:JSON.stringify({text:input.value,source})})
    const model=await response.json()
    if(!response.ok) throw new Error(model.error||'没有保存成功。')
    input.value='';status('已保存在本机，还未发给 Dot。');showDispatch(model.id);await show()
  }catch(e){status(e instanceof Error?e.message:'没有保存成功。')}
  finally{busy=false;button.disabled=false}
})
get('copy').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(instruction.value);status('已复制。请发给已登录的 ChatGPT Dot。')}
  catch{instruction.focus();instruction.select();status('请手动复制选中的交接指令。')}
})
get('refresh').addEventListener('click',show)
document.addEventListener('visibilitychange',()=>{if(!document.hidden) void show()})
// Refresh the local UI only: this does not wake Dot or run a model.
window.setInterval(()=>{if(!document.hidden) void show()},4000)
show()
