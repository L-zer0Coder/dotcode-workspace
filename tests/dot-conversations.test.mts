import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createConversation,
  DOT_LIMIT,
  getConversation,
  listConversations,
  readPendingForDot,
  replyFromDot,
  saveConversationContext,
  sendUserMessage,
  USER_LIMIT,
} from '../scripts/workspace/dot-conversations.mts'
import { reply as replyLegacy, submit as submitLegacy } from '../scripts/workspace/dot-inbox.mts'
import { captureHandoffContext } from '../scripts/workspace/handoff-context.mts'

test('multi-turn Dot conversations preserve order, read/answered state, source reuse, and legacy v1 records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dotcode-conv-'))
  const v2Base = join(dir, 'v2')
  const v1Base = join(dir, 'v1')
  const threadId = '01912345-6789-7000-8000-000000000042'

  try {
    assert.deepEqual(listConversations(v2Base, v1Base), [])

    // Create linked conversation and verify reuse for same Codex session
    const created = createConversation(threadId, '修复登录跳转', v2Base)
    const reused = createConversation(threadId, '另一个标题', v2Base)
    assert.equal(reused.id, created.id)
    assert.equal(created.codexThreadId, threadId)
    assert.equal(created.title, '修复登录跳转')

    // Turn 1: user sends two messages before Dot reads
    const m1 = sendUserMessage(created.id, '  先核对未完成事项  ', v2Base)
    const m2 = sendUserMessage(created.id, '顺便跑一下单测', v2Base)
    assert.equal(m1.seq, 1)
    assert.equal(m2.seq, 2)
    assert.equal(m1.read, false)
    assert.equal(m1.answered, false)

    const beforeRead = getConversation(created.id, v2Base, v1Base)
    assert.equal(beforeRead.pending, 2)
    assert.equal(beforeRead.messages[0]?.read, false)

    // Dot reads pending messages (idempotent)
    const pending1 = readPendingForDot(created.id, v2Base)
    assert.equal(pending1.pendingMessages.length, 2)
    assert.equal(pending1.codexThreadId, threadId)
    const pendingAgain = readPendingForDot(created.id, v2Base)
    assert.equal(pendingAgain.pendingMessages.length, 2)

    const afterRead = getConversation(created.id, v2Base, v1Base)
    assert.equal(afterRead.messages[0]?.read, true)
    assert.equal(afterRead.messages[0]?.answered, false)
    assert.equal(afterRead.messages[1]?.read, true)

    // Dot replies with Markdown
    const r1 = replyFromDot(created.id, '已核对完毕：\n```ts\nconst ok = true\n```', v2Base)
    assert.equal(r1.seq, 3)

    const afterReply = getConversation(created.id, v2Base, v1Base)
    assert.equal(afterReply.pending, 0)
    assert.equal(afterReply.lastDotSeq, 3)
    assert.equal(afterReply.messages[0]?.answered, true)
    assert.equal(afterReply.messages[1]?.answered, true)
    assert.equal(readPendingForDot(created.id, v2Base).pendingMessages.length, 0)

    // Turn 2: user follows up in the same conversation
    const m3 = sendUserMessage(created.id, '继续做第二步', v2Base)
    assert.equal(m3.seq, 4)
    const turn2Pending = readPendingForDot(created.id, v2Base)
    assert.equal(turn2Pending.pendingMessages.length, 1)
    assert.equal(turn2Pending.pendingMessages[0]?.text, '继续做第二步')
    assert.equal(turn2Pending.recentHistory.length, 3)

    // Blank conversation auto-titles from first user message
    const blank = createConversation(null, null, v2Base)
    assert.equal(blank.title, '新对话')
    sendUserMessage(blank.id, '帮我检查一下 README 安装说明', v2Base)
    assert.equal(getConversation(blank.id, v2Base, v1Base).title, '帮我检查一下 README 安装说明')

    // Legacy v1 inbox entries appear as read-only conversations
    const legacy = submitLegacy('旧版留言箱问题', null, v1Base)
    replyLegacy(legacy.id, '旧版回执', v1Base)
    const all = listConversations(v2Base, v1Base)
    assert.equal(all.length, 3)
    const legacyLoaded = getConversation('legacy-' + legacy.id, v2Base, v1Base)
    assert.equal(legacyLoaded.legacy, true)
    assert.equal(legacyLoaded.messages.length, 2)
    assert.throws(() => sendUserMessage('legacy-' + legacy.id, '不能写入', v2Base), /编号/)

    // Validation boundaries
    assert.throws(() => createConversation('../bad', null, v2Base), /编号/)
    assert.throws(() => getConversation('../bad', v2Base, v1Base), /编号/)
    assert.throws(() => sendUserMessage(created.id, '', v2Base), /消息/)
    assert.throws(() => sendUserMessage(created.id, 'a'.repeat(USER_LIMIT + 1), v2Base), /字/)
    assert.throws(() => replyFromDot(created.id, 'a'.repeat(DOT_LIMIT + 1), v2Base), /字/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('handoff context captures read-only Git branch, dirty counts, changed files, and commits for Dot', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dotcode-ctx-'))
  const repo = join(dir, 'sample-repo')
  const v2Base = join(dir, 'v2')
  const v1Base = join(dir, 'v1')
  const threadId = '01912345-6789-7000-8000-000000000099'

  try {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: repo, stdio: 'pipe', windowsHide: true })
    execFileSync('git', ['init', '-b', 'main', repo], { stdio: 'pipe', windowsHide: true })
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test User')
    writeFileSync(join(repo, 'app.txt'), 'v1\n', 'utf8')
    git('add', 'app.txt')
    git('commit', '-m', 'init sample')
    writeFileSync(join(repo, 'app.txt'), 'v2\n', 'utf8')
    writeFileSync(join(repo, 'extra.txt'), 'new\n', 'utf8')

    const ctx = captureHandoffContext({
      workspace: repo,
      codexThreadId: threadId,
      codexThreadName: '完善登录逻辑',
      codexUpdatedAt: 1700000000,
    })
    assert.equal(ctx.workspaceExists, true)
    assert.ok(ctx.git)
    assert.equal(ctx.git.branch, 'main')
    assert.equal(ctx.git.clean, false)
    assert.equal(ctx.git.unstaged, 1)
    assert.equal(ctx.git.untracked, 1)
    assert.equal(ctx.git.recentCommits.length, 1)
    assert.match(ctx.git.recentCommits[0]!, /init sample/)

    const convo = createConversation(threadId, '完善登录逻辑', v2Base, ctx)
    assert.equal(convo.workspace, ctx.workspace)
    sendUserMessage(convo.id, '接着改 app.txt', v2Base)

    const loaded = getConversation(convo.id, v2Base, v1Base)
    assert.equal(loaded.context?.git?.branch, 'main')
    const pending = readPendingForDot(convo.id, v2Base)
    assert.equal(pending.handoffContext?.git?.unstaged, 1)
    assert.equal(pending.handoffContext?.codexThreadId, threadId)

    // Refresh context after cleaning worktree
    git('add', '-A')
    git('commit', '-m', 'finish changes')
    const refreshed = captureHandoffContext({
      workspace: repo,
      codexThreadId: threadId,
      codexThreadName: '完善登录逻辑',
      codexUpdatedAt: 1700000000,
    })
    saveConversationContext(convo.id, refreshed, v2Base)
    assert.equal(getConversation(convo.id, v2Base, v1Base).context?.git?.clean, true)
    assert.equal(getConversation(convo.id, v2Base, v1Base).context?.git?.recentCommits.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
