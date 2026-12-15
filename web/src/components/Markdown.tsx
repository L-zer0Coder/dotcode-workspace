import { useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'
import { copyText } from '../util'

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [done, setDone] = useState(false)
  return (
    <div className="code">
      <div className="code-head">
        <span>{lang || '代码'}</span>
        <button type="button" onClick={async () => { if (await copyText(code)) { setDone(true); setTimeout(() => setDone(false), 1600) } }}>
          {done ? <><Check size={13} />已复制</> : <><Copy size={13} />复制</>}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  )
}

const components: Components = {
  // Block code arrives as <pre><code class="language-x">; unwrap so CodeBlock owns the frame.
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children ?? '')
    const lang = /language-([\w-]+)/.exec(className ?? '')?.[1]
    if (lang || text.includes('\n')) return <CodeBlock code={text.replace(/\n$/, '')} lang={lang ?? ''} />
    return <code className="inline">{children}</code>
  },
  a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>,
  img: ({ alt }) => <span className="muted">[图片：{alt || '未命名'}]</span>,
}

/** Safe Markdown: raw HTML is not rendered (react-markdown default). */
export function Markdown({ text }: { text: string }) {
  return <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown></div>
}
