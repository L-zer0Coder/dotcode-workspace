---
name: dotcode-dot-conversation
description: Read pending messages and the packaged Codex/Git handoff context from an explicitly requested DotCode local conversation, handle them directly in the current ChatGPT Dot conversation, and write the reply back to DotCode without starting Work or Codex.
---

# Handle a DotCode local conversation

Use this skill when the user asks Dot to process a DotCode conversation ID (for example: `请使用 $dotcode-dot-conversation 处理 DotCode 对话 <conversation-id> 的待处理消息，用当前 Dot 对话完成后写回，不要启动 Work 或 Codex。`) or says `继续` in a Dot chat already handling a specific `<conversation-id>`.

## Rules and boundaries

1. Use the attached Windows computer holding the DotCode checkout.
2. Only access the exact `<conversation-id>` explicitly given by the user in this chat. Do not list, scan, or read other conversations or unrelated repositories.
3. Execute the requested work directly in the current Dot conversation. **Never start a Work task, never start Codex, and never call external model APIs.**
4. Keep all conversation files local inside `.dotcode/` (which is Git-ignored). Never commit or upload `.dotcode/` contents.

## Workflow

1. **Read pending user messages and packaged handoff context (and mark them as read):**
   From the DotCode repository root, run:
   ```powershell
   node scripts/workspace/dot-conversations.mts pending <conversation-id>
   ```
   - This prints JSON containing:
     - `conversationId`, `title`, `codexThreadId`, `codexThreadName`
     - `handoffContext` (when created from a Codex session): `workspace` (absolute project directory), `git` (`repoRoot`, `branch`, `head`, `clean`, `staged`/`unstaged`/`untracked`/`conflicts` counts, `changedFiles`, `recentCommits`)
     - `pendingMessages` (unanswered user messages in order) and `recentHistory` (prior turns in this conversation)
   - Running `pending` automatically marks those pending messages as read so the DotCode UI updates immediately to 「Dot 已读取，正在处理」.
   - If `pendingMessages` is empty, tell the user there are no new unread messages in `<conversation-id>` and stop.

2. **Verify project state and perform the requested work:**
   - If `handoffContext.workspace` is provided, work inside that repository directory and verify the live Git branch/status against `handoffContext.git` before making edits.
   - Never reset, stash, discard, or overwrite existing uncommitted user modifications.
   - Follow the user's instructions in `pendingMessages` (using `recentHistory` for prior turns).

3. **Write the reply back to DotCode (Markdown supported, up to 20,000 characters):**
   Prefer `--stdin` in PowerShell so multi-line Markdown and code fences are preserved verbatim without escaping issues:
   ```powershell
   @'
   已完成检查与修改：
   - 变更摘要……
   '@ | node scripts/workspace/dot-conversations.mts reply <conversation-id> --stdin
   ```
   For a short single-line reply, you may also pass text directly:
   ```powershell
   node scripts/workspace/dot-conversations.mts reply <conversation-id> "已完成处理。"
   ```

4. **Confirm briefly in Dot chat:**
   Let the user know the reply has been written back to DotCode and they can continue sending follow-up messages in DotCode and say `继续` here.
