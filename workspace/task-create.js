<details class="quick-task">
    <summary>＋ 新建本地任务</summary>
    <form id="task-create" autocomplete="off">
        <label for="new-id">任务 ID</label><input id="new-id" required pattern="[a-z][a-z0-9-]{0,39}" maxlength="40" placeholder="例如 design-review">
        <label for="new-repo">Git 仓库根目录</label><input id="new-repo" required maxlength="1024" placeholder="C:\Projects\Demo">
        <label for="new-goal">目标</label><input id="new-goal" required maxlength="240">
        <label for="new-next">下一步</label><input id="new-next" required maxlength="240">
        <button class="primary" type="submit">保存任务</button>
        <p id="new-task-status" role="status"></p>
    </form>
  </details>'@
$f=Join-Path (Get-Location) 'workspace/index.html'
$s=[IO.File]::ReadAllText($f).Replace('</head>','<script type="module" src="/task-create.js"></script></head>').Replace('  </aside>',$t+"`n  </aside>")
[IO.File]::WriteAllText($f,$s,$u)
$t=@'
const q=id=>document.getElementById(id)
const form=q('task-create')
form.addEventListener('submit',async event=>{
  event.preventDefault()
  const submit=form.querySelector('button')
  if(submit.disabled) return
  submit.disabled=true
  const status=q('new-task-status')
  const payload={id:q('new-id').value.trim(),repo:q('new-repo').value.trim(),
    goal:q('new-goal').value.trim(),next:q('new-next').value.trim()}
  status.textContent='正在检查 Git 并保存…'
  try{
    const session=await fetch('/api/desktop',{cache:'no-store',redirect:'error'})
    if(!session.ok) throw new Error('本地工作台未连接。')
    const {requestKey}=await session.json()
    const r=await fetch('/api/desktop/task',{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-DotCode-Session':requestKey},body:JSON.stringify(payload)})
    const result=await r.json()
    if(!r.ok)throw new Error(result.error || '任务未保存。')
    form.reset()
    status.textContent='任务已保存。'
    document.dispatchEvent(new CustomEvent('dotcode:created',{detail:{id:result.taskId}}))
  } catch(e){ status.textContent=e instanceof Error ? e.message : '任务未保存。' }
  finally{submit.disabled=false}
})