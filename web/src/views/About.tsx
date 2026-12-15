import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="about-title">
      <div className="dialog-head">
        <h2 id="about-title">DotCode 怎么工作</h2>
        <button className="icon-btn" type="button" onClick={() => ref.current?.close()} aria-label="关闭"><X size={17} /></button>
      </div>
      <ol className="about-steps">
        <li><b>选 Codex 会话</b>：左侧选任意项目，点「交给 Dot」自动采集该项目的目录、Git 分支、未提交改动和最近提交，打包保存到本机。</li>
        <li><b>在对话里发需求</b>：按 Enter 发送，DotCode 自动保存消息并复制含 <code>$dotcode-dot-conversation</code> 的交接指令。</li>
        <li><b>首次粘贴给已登录 Dot</b>：把指令粘贴到你已登录的 ChatGPT Dot（可点「本地 Dot」一键唤起桌面客户端）。Dot 读取上下文包和消息、直接完成任务并把 Markdown 回复写回这里。</li>
        <li><b>同对话多轮追问</b>：后续继续在这里发消息，只需对同一条 Dot 对话说「继续」。</li>
      </ol>
      <h3>能力与安全边界</h3>
      <ul className="about-list">
        <li>无需在 DotCode 里登录 ChatGPT，也不会读取或复制桌面版登录凭证。</li>
        <li>DotCode 不会自动后台代发消息，不调用模型 API，不启动 Work 或 Codex。</li>
        <li>上下文快照与对话只保存在被 Git 忽略的本机 <code>.dotcode/</code> 目录中，自动刷新只读本机文件。</li>
      </ul>
    </dialog>
  )
}
