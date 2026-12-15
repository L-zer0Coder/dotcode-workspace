# Dot 本地任务检查点

任务在 `.dotcode/tasks/` 独立保存，每次记录新增一个带校验值的修订，不会覆盖旧版本。任务状态只在本机，不进入 Git。

```powershell
node scripts/phase-2/task.mts new --id docs --repo <授权者的Git仓库根目录> --goal "完善文档" --next "检查示例"
node scripts/phase-2/task.mts list
node scripts/phase-2/task.mts show --id docs
node scripts/phase-2/task.mts resume --id docs
node scripts/phase-2/task.mts checkpoint --id docs --next "运行验证"
```

`show` 只查看，`resume` 还会对照实时 Git 的分支、HEAD 和状态。如果状态不一致，先查看改动，再记录新检查点。状态相同不代表内容相同；这不是写入许可或互斥锁。任务的目标与下一步由用户或 Dot 明确提供，不从私有聊天中自动提取。

已在两个隔离仓验证 A → B → A、A 变化后拒绝旧状态、记录后可以续做、B 版本和工作区未受影响。本地任务面板已接入只读列表与详情。
