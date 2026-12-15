# DotCode Phase 0 可行性验证

**状态：真实历史和只读元数据交接包已验收；执行权移交尚未验收。** 当前工作由 Dot 主对话直接执行，不派发 Work 或 Codex 开发任务，不启动模型运行或购买额度。

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| Windows 本地工作区 | 已验证 | Git 2.55.0.windows.5、Node.js 24.16.0、npm 11.13.0；Dot 能读取、修改指定项目并运行测试。 |
| Codex App Server 本地协议 | 仅验证握手及空环境 | 桌面随附版本 0.177.4 的生成 schema 已核对；隔离空环境握手和线程空列表通过。对不存在的线程，`thread/read` 和 `thread/turns/list` 返回 `-32600`，`thread/items/list` 返回 `-32601`。这不证明真实线程有或没有该接口。 |
| 协议客户端 | 已验证模拟行为 | 类型检查通过；9 项模拟测试通过，覆盖分段帧、权限边界、超时及分页约束。 |
| Git 与交接包 | 已验证测试仓 | 用隔离 Git 仓实际产生暂存、未暂存和未跟踪状态，生成本地交接包，并验证 SHA-256 能识别内容改变。此包不包含真实用户历史。 |
| 从真实已授权线程读取、分页、生成交接包 | 已验证 | 只读历史索引及 Git 快照通过本地校验；见末节。 |
| Dot Skill、跨线程接管、共享记忆与反向交还 | 未验收 | 不把单次本地工作区访问、空协议握手或模拟测试当作完成接管。 |

## 默认执行路径和任务切换（补充决定）

按 [DotCode 任务切换决定](TASK-SWITCHING.md) 执行：用同一个 Dot 对话直接开发，用本地可点击任务列表保存和切换各任务的上下文。首版续做由用户在 Dot 对话确认；未验证第三方可以自动切换 Dot 原生线程。界面和端到端续做尚待验收。

## 本地复测

从 DotCode 根目录运行：

```powershell
npm.cmd run typecheck
npm.cmd test
node scripts/phase-0/handoff-smoke.mts
```

最后一条只在 `artifacts/phase-0/` 创建用后可查的测试仓和交接包。不会启动 Codex、不改其他项目。真实对话、令牌、生成的协议 schema 和私有试验产物均不进入 Git。真实历史验证必须先明确允许的线程和目录，始终保持只读。项目发布前仍需完成后续阶段的验收。

## 执行方式

独立 Work 和 Codex 的额度关系见[OpenAI 帮助](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)。

## Dot 直接续做：Windows 双任务实测

这是 Phase 0 的命令行验证，不是正式侧栏，也不依赖 Codex 历史。

1. `node scripts/phase-0/dot-resume.mts prepare` 在忽略目录生成两个独立测试仓和带 SHA-256 的检查点，输出本次运行 ID。
2. `node scripts/phase-0/dot-resume.mts inspect <运行ID> task-a` 查看任务 A；检查 B 后再回到 A，两次取得同一份 A 检查点。每次查看都重新核对分支、HEAD、工作区状态和文件哈希。
3. 同一 Dot 对话在核对 A 的路径与原文后，只在 A 的 `greeting.txt` 追加 `from dot` 一行（LF 行尾）。未派发 Work 或 Codex，也未调用模型 API。
4. `node scripts/phase-0/dot-resume.mts verify <运行ID>` 验证 A 只有预期的未暂存改动，B 完全不变，两个 HEAD 均未移动。再次查看 B 正常；用原检查点再次查看 A 被判定已过期。

**已验证**：分任务读取、A → B → A 切换，以及 Dot 从检查点续做到本地文件。**本次测试仓未覆盖**：可点击界面、注册本地 Skill 后的调用、真实 Codex 历史及反向交还。阶段报告不能把测试仓当成真实历史。


## 已授权真实历史与交接包实测

在原生桌面只读接口中，先核对同名线程与工作区路径，再用互不重叠的两页历史和一页条目续页交叉检查分页。随后升级本机桌面 CLI 的协议版本到 `0.178.0-alpha.5`，重新生成并核对所需 schema。独立 App Server **实际成功**执行了 `thread/list`、`thread/read`、`thread/turns/list` 和 `thread/items/list`，没有创建、恢复或执行模型任务。

- 完整采样范围：全部轮次的元数据，以及最后一轮的全部条目元数据；没有导出正文或工具输出。轮次与条目均确实跨页读取。真实数据与本地证据只在 Git 忽略目录。
- 对授权工作区使用 Git 只读命令获取分支、HEAD、状态分类数量以及状态指纹。不保存文件列表、文件内容、补丁或绝对路径。
- `real-handoff.mts prepare` 构建最小包；Dot 读取项目内验证 Skill 的流程，在独立命令中通过 `verify` 核对三个文件哈希、原始索引和实时 Git 状态。未写入验收用工作区。篡改包的副本与错误仓库都被拒绝。
- 此验证不等于本地 Skill 在产品侧成功注册或触发，不等于已获接管写入权。真实用户历史已验证；界面、执行权移交及反向交还尚未实测。

在项目根目录复测，使用本地生成目录名称及显式授权的绝对路径：

```powershell
node scripts/phase-0/real-handoff.mts prepare <探测目录名> <项目绝对路径>
node scripts/phase-0/real-handoff.mts verify <交接包目录名> <项目绝对路径>
```
