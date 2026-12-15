# Dot 接管：需求和验收条件

**状态：阻塞，未实现。** v0.3.0 只能打开 Codex 原会话，不会把会话交给 Dot。

## 验收条件

1. 在 DotCode 里选中已有 Codex 会话，点击「交给 Dot 接管」。只读取明确选中的源会话，保留项目目录、当前版本、未完成事项和验证记录。不复制凭据，不将本机会话内容上传到 GitHub。
2. 每条源会话对应一个用户可打开、可继续发消息的独立 Dot 子线程。重复点击应继续打开已经关联的线程，不静默新建重复任务。
3. 接管必须在执行前确认使用 GPT-6.3 Astra Persistent，并且只计入 Dot 额度。不能把模型名写进提示词当作设置成功，不能把线程显示为 Dot 当作计费证明，也不能回退到 Work 或 Codex。
4. 用一条获准的测试会话验收：源线程不被改写，不启动 Codex 模型；新线程能在同一项目目录继续，并且从界面切换到另一条任务再切回时保留各自上下文。

## 当前边界

已验证 Dot 可以直接执行工作，也能列出现有的独立任务，但没有找到可由 DotCode 调用、并在开跑前验证为「只计入 Dot 额度」的子线程创建入口。OpenAI 的说明区分 Dot 直接执行和创建新的 ChatGPT/Codex 任务：后者使用共享额度。不能仅凭选择模型或拥有独立任务列表判断使用哪种额度。

在能够预先验证模型、执行方式和额度归属之前，不提供会自动提交任务的「接管」按钮，也不以打开原 Codex 会话代替接管。

参考：[ChatGPT 与 Codex 共享额度说明](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-shared-usage-limits) · [Dot 任务和记忆](https://learn.chatgpt.com/docs/dots/tasks-and-memory)
