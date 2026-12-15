# 本地写入权

DotCode 的参与者在编辑前先核对检查点，再取得仓库级租约；完成并记录新检查点后释放。侧栏浏览与复制不申请也不释放租约。

```powershell
node scripts/phase-3/lease.mts status --repo <已授权的仓库根路径>
node scripts/phase-3/lease.mts acquire --repo <已授权的仓库根路径> --task <任务ID>
node scripts/phase-3/lease.mts release --repo <已授权的仓库根路径> --token <获取时返回的本地令牌>
node scripts/phase-3/lease-smoke.mts
```

租约只约束遵循流程的 DotCode 写入者；不会关闭编辑器，也不能阻止外部 Git、Codex 或人手动修改。外部执行者仍须明确停止并核对实时 Git 状态。令牌只用于本地释放，不写入任务备注，不通过聊天或远程 Git 传播。命令崩溃遗留的保护文件不会按时间自动清掉，须先查明进程已停止再人工处理。

已实测两个并发进程抢同一仓库，只一方胜出；错误令牌不能释放，有效释放后可重新获取。该测试使用隔离的示例仓库。
