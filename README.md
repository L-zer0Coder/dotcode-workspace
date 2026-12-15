# DotCode · 本地连续开发（免登录联动本机 ChatGPT 桌面版 Dot）

DotCode 让同一个 **ChatGPT Dot** 承接本机 Codex 会话或从任务检查点续做：左侧 DotCode 窗口负责选会话、管多轮交接消息与任务检查点，直接唤起你 Windows 本机**已登录的 ChatGPT 桌面客户端**执行。**不调用模型 API，不启动 Work/Codex，不读取或转存登录凭证，不承诺或更改任何额度。**

---

## 一、首次安装与配置（3 步必看）

### 前置条件
1. Windows 10/11（64 位），已安装 **Node.js 24.16+**、**Git** 和 Microsoft Edge。可选的双栏预览另外需要 WebView2。
2. 已安装并登录官方 **Windows 版 ChatGPT 桌面客户端**（系统注册命令为 `chatgpt-desktop.exe`），并在 ChatGPT 的 Dot 设置中开启 **「连接这台电脑（Connect your computer）」**。

### 第 1 步：安装依赖并注册本机 `.codex\skills`（使用 Dot 交接时需要）

在项目根目录打开 Windows PowerShell 运行：

```powershell
npm.cmd ci
powershell.exe -NoProfile -File scripts/Install-DotCode-Skill.ps1
```

> **为什么要安装到 `.codex\skills`？**
> - `Install-DotCode-Skill.ps1` 会把仓库内的 `skills/dotcode-dot-conversation/` 自动安装到你本机的 **`%USERPROFILE%\.codex\skills\dotcode-dot-conversation\`**（包含 `SKILL.md` 与 `agents/openai.yaml`），如果设置了绝对路径形式的 CODEX_HOME，则安装到该目录下的 skills。安装程序只在本机副本中写入当前仓库的绝对路径。
> - 安装后，你本机已连接电脑的 ChatGPT Dot 就能直接识别 `$dotcode-dot-conversation` 指令，自动定位到 DotCode 目录读取待处理消息并把回复写回，无需每次手动告诉 Dot 脚本路径，也不会把你的个人电脑路径提交到 Git。
> - 如果之后移动了 DotCode 仓库目录，重新运行一次 `scripts/Install-DotCode-Skill.ps1` 即可更新路径。

### 第 2 步：打开工作台

双击仓库中的 **DotCode.cmd**，默认在 Edge 独立窗口打开工作台；也可以运行 npm.cmd run board 后在浏览器打开终端显示的本机地址。工作台不要求再登录。要打开已登录的 ChatGPT 桌面客户端，请点「打开 Dot」。

如需桌面快捷方式，可运行：

~~~powershell
powershell.exe -NoProfile -File scripts/Install-DotCode-Shortcut.ps1
~~~

双栏网页预览是另外的可选模式。运行 scripts/Build-DotCode-Window.ps1 后用 DotCode.cmd --web-preview 打开。内置网页与桌面客户端不是同一个登录环境，可能会要求另行登录。

---


## 二、和本机 Dot 多轮对话的使用方法

DotCode 顶部提供 **「会话 · 交接 · 任务」** 三个标签页，右上角可随时点击 **「本地 Dot」** 唤起桌面版 ChatGPT Dot：

| 步骤 | 你在 DotCode 做什么 | 发生了什么 |
| --- | --- | --- |
| **1. 选择会话** | 在 **「会话」** 标签点击任意本机 Codex 会话，点 **「交给 Dot」**（或在「交接」点「新对话」） | 自动创建或复用关联该 Codex 会话的多轮交接对话（次级按钮「在 Codex 打开」仍可打开原 Codex 线程） |
| **2. 发送首条消息** | 在底部输入框写明需求，按 `Enter` 发送（`Shift+Enter` 换行） | 消息保存在本机 `.dotcode/dot-conversations-v2/`，**自动复制含 `$dotcode-dot-conversation` 的交接指令**；需要时点「打开 Dot」唤起桌面客户端 |
| **3. 首次粘贴确认** | 在弹出的本机 ChatGPT Dot 输入框按 **`Ctrl+V`** 并回车（每个对话只需做这一次） | 已连接本机的 Dot 触发 `dotcode-dot-conversation` Skill，读取待处理消息、在当前对话直接完成开发，并把 Markdown 回复写回 DotCode |
| **4. 查看状态与回复** | 留在 DotCode 对话页即可（每 3 秒只读刷新本机文件，不唤醒模型） | 消息状态实时从 `等待 Dot 读取` → `Dot 已读取，正在处理` → `Dot 已回复`；回复支持安全 Markdown 与代码块一键复制，顶栏与窗口标题提示未读数 |
| **5. 同一对话继续追问** | 继续在底部输入框发新消息 | 无需重新创建对话或重新复制编号，直接对本机 ChatGPT 当前那条 Dot 对话说一句 **「继续」** 即可处理所有新消息 |

### 为什么免登录、为什么仍需按一次 `Ctrl+V`？（机制与边界说明）

- **免登录原理**：默认启动模式不内嵌需要单独登录的网页右栏，而是直接调用 Windows 本机已安装的 ChatGPT 桌面客户端（`OpenAI.Codex` 包注册的 `chatgpt-desktop.exe` 官方 `AppUriHandler`），不读取、不复制任何 Cookie 或账号令牌。
- **为什么不后台静默替你发消息**：本机随附的 `codex.exe app-server`（已核对 `v0.178.0-alpha.5` 协议定义）中的 `thread/start`、`turn/start` **仅支持启动消耗 Codex 额度的会话**，官方未开放外部程序在后台静默向 Dot 发消息的 `dot/*` API；DotCode 也不会使用键盘注入替你自动按回车。
- 接口参考：[Codex App Server](https://learn.chatgpt.com/docs/app-server) · [桌面应用深链接](https://learn.chatgpt.com/docs/app/commands#deep-links) · [Dot 任务与记忆](https://learn.chatgpt.com/docs/dots/tasks-and-memory)

---

## 三、命令行与本地开发验证

### 开发与自动化验收

```powershell
npm.cmd run verify     # 前后端类型检查 + 前端构建 + 单测 + 进程争用租约测试 + 连续性恢复测试
npm.cmd run board      # 仅启动本机服务 http://127.0.0.1:17316/
npm.cmd run web:dev    # 启动前端 Vite 热更新调试（接口代理至 17316）
```

默认自动识别 Windows 桌面版附带的 `codex.exe`（仅用于官方只读会话目录查询），也可通过环境变量 `DOTCODE_CODEX_EXE` 指定受信任的本机 `codex.exe`。

### Dot 本地对话 CLI（由 `$dotcode-dot-conversation` 自动调用）

```powershell
# 读取指定对话的未回复消息并标记为「Dot 已读取」
node scripts/workspace/dot-conversations.mts pending <conversation-id>

# 通过标准输入安全写回多行 Markdown 回复（推荐，避免 PowerShell 转义问题）
@'
已完成处理：
- 修改与验证结果……
'@ | node scripts/workspace/dot-conversations.mts reply <conversation-id> --stdin

# 查看完整本地对话记录
node scripts/workspace/dot-conversations.mts show <conversation-id>
```

旧版 `.dotcode/dot-inbox-v1/` 中的单轮留言记录无需迁移，会在「交接」列表中自动以只读对话兼容显示。

### 任务检查点、写入租约与交还 Codex

在界面的 **「任务」** 标签可查看检查点、新建任务并一键「复制续做指令并唤起本地 Dot」；命令行同样支持完整写入权保护流程：

```powershell
node scripts/phase-2/task.mts new --id demo --repo "C:\path\to\authorized-repo" --goal "整理项目文档" --next "检查 README"
node scripts/phase-3/session.mts begin --id demo
# 在获准的仓库中编辑、测试、提交。保留 begin 返回的本地 sessionId。
node scripts/phase-3/session.mts finish --id demo --session <sessionId> --next "复核示例"
```

`begin` 只接受干净且和检查点一致的仓库；`finish` 保存下一版本再释放写入权。不能替人阻止外部 Git 或编辑器，也不自动复位、清理或丢弃已有修改。当 Codex 额度恢复、用户明确希望交回 Codex 时，`node scripts/phase-5/handback.mts demo` 会生成可手动转交的 Markdown，不自动启动或续写 Codex。

### 共享笔记与检查点备份恢复

```powershell
node scripts/phase-4/memory.mts list --id demo
node scripts/phase-4/memory.mts append --id demo --base-revision 0 --source dot --text "首次验收完成"
node scripts/phase-8/backup.mts save --id demo
node scripts/phase-8/backup.mts restore --id demo-copy --backup <backup-id> --repo "C:\path\to\authorized-repo"
```

笔记按任务分开，写入前检验版本，旧版本不可覆盖；来源字段是操作者标记，不是身份认证。恢复是把一个检查点复制到新的任务 ID，只接受同分支同提交的干净仓库，不恢复源码、历史、凭据或写入租约。源代码备份请使用 Git。

---

## 四、边界与隐私说明

- [隐私与验收记录](docs/FEASIBILITY.md)：官方只读 App Server 分页已用授权样本验证。只导出元数据，不自动读取其他任务或抓取私有数据库。
- [任务切换](docs/TASK-SWITCHING.md)、[检查点](docs/TASK-CHECKPOINTS.md)、[写入权](docs/LOCAL-LEASE.md)、[自动接管阻塞说明](docs/DOT-TAKEOVER.md)：本地工作台不是原生 Dot 子线程创建接口。旧 Codex 线程的写入权必须先由用户明确终止，不会自动关闭。
- **不向 GitHub 推送任何本机私有数据**：`.dotcode/`（任务、多轮对话、租约、笔记、构建缓存）、`.dotcode-input/`、`artifacts/`、`web/dist/`、日志与补丁文件均已被 `.gitignore` 排除。Git 不会自动移除已跟踪文件；不要强制添加这些目录，也不要提交安装后生成的本机 Skill 副本。

- **交接可见范围**：本机交接可能包含仓库绝对路径、会话标识、改动文件名、最近提交标题以及你输入的消息。授权 Dot 处理对应编号后，Dot 可以读取这些内容。请勿在消息或提交标题中放入密钥；对外分享截图前请先遮挡真实项目和会话信息。
