import { expect, it, vi } from 'vitest'
import { resolve } from 'node:path'
import { createDesktopReader } from './local-codex-reader'
import { nativeActivity, projectPage, catalogActivity } from './local-codex-native-page'
import { changeLayout } from './local-codex-layout'
import * as layoutStore from './local-codex-layout'
import { encodeQuestionReply } from './local-codex-question-history'
import type { Call } from './local-codex-connection'
const id = '00000000-0000-4000-8000-000000000001'
const project = resolve('fixture')
const turn = { id: 'turn', status: 'inProgress', startedAt: 1 }
const active = { type: 'active', activeFlags: [] }
const row = { id, project, title: 'test', updated: 1, archived: false, native: 'a' }
it('keeps the official active spinner through silence and distinguishes waiting, unloaded and terminal states', () => {
  expect(nativeActivity(active, turn, 1)).toMatchObject({
    state: 'working',
    lifecycle: { state: 'working', turnId: 'turn' }
  })
  expect(nativeActivity({ ...active, activeFlags: ['waitingOnUserInput'] }, turn, 1).state).toBe(
    'waiting'
  )
  expect(nativeActivity({ ...active, activeFlags: ['waitingOnApproval'] }, turn, 1).state).toBe(
    'permission'
  )
  expect(nativeActivity({ type: 'notLoaded' }, turn, 1).state).toBe('unconfirmed')
  for (const [status, state] of [
    ['completed', 'done'],
    ['failed', 'failed'],
    ['interrupted', 'interrupted']
  ]) {
    expect(nativeActivity({ type: 'idle' }, { ...turn, status }, 1).state).toBe(state)
  }
})
it('projects Desktop async questions and removes answered cards with the native call ID', () => {
  const question = {
    turnId: 'turn',
    item: {
      type: 'agentMessage',
      id: 'call',
      delivery: 'async',
      text: 'Pick',
      questions: [{ title: 'Pick', options: ['Blue', 'Green'] }]
    }
  }
  const activity = nativeActivity(active, turn, 1)
  const first = projectPage({ data: [question] }, activity, turn)
  const pending = first.questions.get('call')!
  expect(pending[0]?.options).toEqual([{ label: 'Blue' }, { label: 'Green' }])
  const answer = {
    turnId: 'turn',
    item: {
      type: 'userMessage',
      id: 'answer',
      clientId: 'receipt',
      content: [{ type: 'text', text: encodeQuestionReply(pending, ['Blue']) }]
    }
  }
  const next = projectPage({ data: [answer, question] }, activity, turn)
  expect(next.questions.size).toBe(0)
  expect(next.page.messages.map((m) => m.role)).toEqual(['assistant', 'user'])
  expect(next.page.messages[1]?.blocks[0]).toMatchObject({ text: '> Pick\n\nBlue' })
  expect(next.page.deliveries.receipt).toBe('received')
})
it('uses native cursors scoped to a catalog entry and fails closed after removal or a cwd mismatch', async () => {
  let visible = true,
    cwd = project
  const items = vi.fn((params: Record<string, unknown>) => ({
    data: [],
    nextCursor: params.cursor ? null : 'private'
  }))
  const call: Call = async (method, params) => {
    if (method === 'thread/read') {
      return { thread: { id, cwd, status: active } }
    }
    if (method === 'thread/turns/list') {
      return { data: [turn] }
    }
    if (method === 'thread/items/list') {
      return items(params)
    }
    throw new Error('unexpected request')
  }
  const reader = createDesktopReader(
    () => ({ home: project, receipts: project, connect: async () => ({ call, close: () => {} }) }),
    async () => ({ projects: [], rows: visible ? [row] : [], place: (r) => r })
  )
  const first = await reader.read(id)
  expect(first.activity.state).toBe('working')
  expect(JSON.stringify(first.older)).not.toContain('private')
  expect((await reader.read(id, first.older!)).older).toBeNull()
  expect(items.mock.calls[1]?.[0].cursor).toBe('private')
  await expect(reader.read(id, { revision: first.revision, before: -1 })).rejects.toThrow()
  cwd = resolve('different')
  await expect(reader.read(id)).rejects.toThrow()
  cwd = project
  visible = false
  await expect(reader.read(id)).rejects.toThrow()
  expect(items).toHaveBeenCalledTimes(2)
})
it('archives reversibly and reorders only projects or siblings inside Orca', () => {
  const list = {
    desktop: true,
    skipped: 0,
    projects: ['a', 'b'].map((id) => ({ id, name: id, root: id })),
    threads: ['one', 'two', 'three'].map((id) => ({
      ...row,
      id,
      group: id === 'three' ? 'b' : 'a'
    }))
  }
  let layout = changeLayout(
    list,
    { projects: [], groups: [], archived: [] },
    { kind: 'project', id: 'b', target: 'a', after: false }
  )
  layout = changeLayout(list, layout, { kind: 'thread', id: 'one', target: 'two', after: true })
  layout = changeLayout(list, layout, { kind: 'archive', id: 'one', archived: true })
  expect(layout).toEqual({
    projects: ['b', 'a'],
    groups: [['a', ['two', 'one']]],
    archived: ['one']
  })
  expect(
    changeLayout(list, layout, { kind: 'archive', id: 'one', archived: false }).archived
  ).toEqual([])
  expect(() =>
    changeLayout(list, layout, { kind: 'thread', id: 'one', target: 'three', after: true })
  ).toThrow()
  expect(list.threads[0]?.archived).toBe(false)
})
it('recovers a missing batch row, follows active to completed and never reads message items for the sidebar', async () => {
  const layout = vi.spyOn(layoutStore, 'organized').mockImplementation(async (list) => list)
  vi.useFakeTimers()
  try {
    let running = true
    const call: Call = async (method) => {
      if (method === 'thread/list') {
        return { data: [] }
      }
      if (method === 'thread/read') {
        return { thread: { id, cwd: project, status: running ? active : { type: 'notLoaded' } } }
      }
      if (method === 'thread/turns/list') {
        return { data: [{ ...turn, status: 'completed', completedAt: 123 }] }
      }
      throw new Error('unexpected body or write request')
    }
    const reader = createDesktopReader(
      () => ({
        home: project,
        receipts: project,
        connect: async () => ({ call, close: () => {} })
      }),
      async () => ({ projects: [], rows: [row], place: (r) => r })
    )
    expect((await reader.list()).threads[0]?.activity?.state).toBe('working')
    running = false
    await vi.advanceTimersByTimeAsync(1100)
    expect((await reader.list()).threads[0]?.activity).toMatchObject({
      state: 'done',
      at: 123000,
      lifecycle: { turnId: 'turn' }
    })
  } finally {
    layout.mockRestore()
    vi.useRealTimers()
  }
})

it('requires a completed compaction on the current turn and drops it on the next turn', () => {
  const done = { id: 'turn', status: 'completed' }
  const idle = { type: 'idle' }
  const item = { id: 'compression', type: 'contextCompaction' }
  const result = { data: [{ turnId: done.id, item }] }
  const history = projectPage(result, nativeActivity(idle, done, 1), done).page
  expect(history.activity.compacted).toBe(true)
  expect(history.messages).toHaveLength(1)
  expect(catalogActivity(idle, { ...done, compacted: true }, 1).compacted).toBe(true)
  for (const status of ['interrupted', 'failed', 'inProgress']) {
    const current = { ...done, status }
    const page = projectPage(
      result,
      nativeActivity(status === 'inProgress' ? active : idle, current, 1),
      current
    ).page
    expect(page.activity.compacted).toBeUndefined()
    expect(page.messages).toHaveLength(0)
  }
  const next = { ...done, id: 'next' }
  expect(
    projectPage(result, nativeActivity(idle, next, 2), next).page.activity.compacted
  ).toBeUndefined()
  expect(
    projectPage(
      { data: [{ turnId: done.id, item: { ...item, completed: false } }] },
      nativeActivity(idle, done, 1),
      done
    ).page.activity.compacted
  ).toBeUndefined()
})
