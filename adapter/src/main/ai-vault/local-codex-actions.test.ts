import { expect, it } from 'vitest'
import { desktopAction, openQueueEditor } from '../../shared/ai-vault/contracts/local-codex-actions'
import { projectPage } from './local-codex-native-page'
import { liveCodexMessages } from '../../shared/ai-vault/local-codex-stream'
import { liveTarget } from './local-codex-live-request'

const id = '00000000-0000-4000-8000-000000000001'
const turnId = '00000000-0000-4000-8000-000000000002'
it('only offers single-request decisions and respects explicit provider restrictions', () => {
  const request = {
    id: 42,
    method: 'item/commandExecution/requestApproval',
    params: {
      threadId: id,
      turnId,
      command: 'echo hello',
      availableDecisions: ['accept', 'acceptForSession', 'decline']
    }
  }
  const decision = liveTarget(id, turnId, [request])?.decision
  expect(decision?.approval?.options.map((o) => o.send)).toEqual(['accept', 'decline'])
  expect(
    decision?.respond([{ selected: [decision.approval!.options[0]!.label], other: null }])
  ).toBe('accept')
  expect(
    liveTarget(id, turnId, [
      { ...request, params: { ...request.params, availableDecisions: ['acceptForSession'] } }
    ])
  ).toBeNull()
  expect(liveTarget(id, id, [request])).toBeNull()
})
it('projects retry and plan rows and overlays only current growing output once', () => {
  const data = ['orcaError', 'orcaPlan', 'agentMessage'].map((type) => ({
    turnId,
    item: {
      id: type,
      type,
      text: 'Hi',
      message: 'Reconnecting 2/5',
      willRetry: true,
      plan: [{ step: 'check', status: 'inProgress' }]
    }
  }))
  const { page } = projectPage(
    { data },
    { state: 'working', lifecycle: { state: 'working', turnId, timestamp: 1 } },
    { id: turnId }
  )
  expect(page.messages[1]?.blocks[0]).toMatchObject({ type: 'tool-call', name: 'update_plan' })
  expect(page.messages[2]?.blocks[0]).toMatchObject({
    type: 'text',
    text: expect.stringContaining('Reconnecting')
  })
  const row = { turnId, itemId: 'agentMessage', text: 'Hi there', at: 1 }
  page.streams = [row, { ...row, turnId: id }]
  const live = liveCodexMessages(page)
  expect(live).toHaveLength(3)
  expect(live[0]?.blocks[0]).toMatchObject({ text: 'Hi there' })
  expect(page.messages[0]?.blocks[0]).toMatchObject({ text: 'Hi' })
  expect(liveCodexMessages({ ...page, activity: { state: 'done' } })).toBe(page.messages)
})
it('uses the complete versioned queue draft and refuses a stale edit without falling back to the clipped label', async () => {
  const row = { messageId: 'one', revision: 'a'.repeat(64), text: 'clipped' }
  const text = `${'x'.repeat(5000)}\nlast line`
  const edit = await openQueueEditor(async () => ({ status: 'ok', text }), id, row, false, false)
  expect(edit).toEqual({ kind: 'edit', id, messageId: 'one', revision: row.revision, text })
  await expect(
    openQueueEditor(async () => ({ status: 'stale' }), id, row, false, false)
  ).rejects.toThrow()
  expect(desktopAction.safeParse({ ...edit, revision: undefined }).success).toBe(false)
  expect(desktopAction.safeParse({ kind: 'delete', id, messageId: 'one' }).success).toBe(false)
  expect(
    desktopAction.safeParse({ kind: 'rename', id, title: '   ', previous: 'old' }).success
  ).toBe(false)
  expect(desktopAction.safeParse({ kind: 'compact', id, turnId }).success).toBe(true)
})
it('projects the native compaction notice with measured sizes, including increases, and never borrows sizes for older turns', () => {
  const data = [turnId, 'older'].map((turnId) => ({
    turnId,
    item: { id: 'event', type: 'contextCompaction' }
  }))
  const { page } = projectPage(
    { data },
    { state: 'done' },
    null,
    undefined,
    undefined,
    new Map([[turnId, { before: 23272, after: 26863 }]])
  )
  expect(page.messages).toHaveLength(2)
  expect(page.messages[0]?.blocks[0]).toMatchObject({ presentation: 'compaction' })
  expect(page.messages[0]?.blocks[0]).not.toHaveProperty('compaction.tokensBefore')
  expect(page.messages[1]?.blocks[0]).toMatchObject({
    presentation: 'compaction',
    compaction: { tokensBefore: 23272, tokensAfter: 26863 }
  })
})
