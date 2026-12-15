# DotCode

**Pick up where your coding agent left off.**

A local-first Windows workspace for browsing Codex conversations, tracking Git checkpoints, and handing a task off to your existing ChatGPT Dot.

![DotCode workflow: browse local conversations, save a checkpoint, then hand off to your existing Dot](docs/workflow.svg)

## What you can do

- **Find the right conversation.** Browse indexed Codex conversations grouped by project folder, search by title, and open the original in the desktop app.
- **Save where you stopped.** Store the repository, branch, commit, goal and next step for each task. Switch tasks without mixing their checkpoints.
- **Hand off to Dot.** Save a local request and send its reference to the Dot you already use. With this computer connected, Dot can read the request and write a reply back to your workspace. DotCode does not ask you to sign in again or request an API key.

## Quick start · Windows

**Needs:** Git, Microsoft Edge and Node.js 24.16+. To browse conversations, install and sign in to the Windows ChatGPT/Codex desktop app first.

```powershell
git clone https://github.com/kanfeng-eng/dotcode-workspace.git
cd dotcode-workspace
.\DotCode.cmd
```

1. **项目 / Projects**: select a folder to see its conversations. **打开 / Open** opens the original; it never submits a prompt.
2. **任务管理 / Tasks**: create a task, set a Git repository and a next step, and save your checkpoint.
3. **交给 Dot / Hand off to Dot**: save your request, then send the generated reference in your existing Dot chat. Replies appear locally when Dot writes them back.

Want a desktop shortcut? Run `powershell.exe -NoProfile -File scripts/Install-DotCode-Shortcut.ps1` from the checkout.

## Boundaries

DotCode is independent of OpenAI. It uses the local Codex App Server for indexed conversation metadata and does not upload your history or read conversation bodies in the project browser. Tasks, notes, and handoffs live in an ignored folder inside the checkout. The app listens on loopback, not on the network.

**This is not a real-time Dot client.** Dot handoff is manual. DotCode does not create native Dot threads, choose a model or change usage limits. Manually running a prompt after you open Codex follows Codex's own usage rules.

## Development

```powershell
npm.cmd ci
npm.cmd run verify
```

See [Git checkpoints](docs/TASK-CHECKPOINTS.md), [cooperative writer locks](docs/LOCAL-LEASE.md), and [Codex App Server](https://learn.chatgpt.com/docs/app-server).

<details>
<summary>简体中文</summary>

DotCode 是一个 Windows 本地工作台：打开就能按项目浏览 Codex 对话标题，点选原对话；用 Git 检查点记录做到哪、下一步要做什么；也能给你已经在用的 Dot 留一条本地交接请求。启动无需再次登录，但交接指令仍由你在现有 Dot 中发送。

</details>

If this makes switching projects less painful, a ⭐ helps others find it.
