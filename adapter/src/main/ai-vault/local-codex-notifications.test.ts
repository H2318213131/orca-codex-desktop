import { expect, it } from 'vitest'
import type {
  LocalCodexList,
  LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'
import { newCodexNotifications } from './local-codex-notifications'

it('only announces fresh transitions and keeps private history out of shared notification payloads', () => {
  const row: LocalCodexThread = {
    id: 'private-id',
    title: 'private-title',
    project: 'private-path',
    archived: false,
    updated: 1,
    activity: { state: 'working', at: 100 }
  }
  const before: LocalCodexList = { threads: [row], desktop: true, projects: [], skipped: 0 }
  const done: LocalCodexThread = { ...row, activity: { state: 'done', at: 200 } }
  const after = {
    ...before,
    threads: [done, { ...done, archived: true }, { ...done, access: 'restricted' as const }]
  }
  const targets = new Map()
  const events = newCodexNotifications(before, after, 150, targets)
  expect([...targets.values()]).toEqual([{ id: row.id, kind: 'done', title: 'private-title' }])
  expect(events).toMatchObject([{ source: 'agent-task-complete', agentState: 'done' }])
  expect(JSON.stringify(events)).not.toContain('private-')
  expect(newCodexNotifications(after, after, 150)).toEqual([])
  expect(newCodexNotifications(before, after, 250)).toEqual([])
  expect(
    newCodexNotifications(
      before,
      { ...after, threads: [{ ...row, activity: { state: 'permission', at: 200 } }] },
      150
    )[0]?.agentState
  ).toBe('blocked')
})
it('uses the current display title without falling back to the project path or thread id', () => {
  const before: LocalCodexList = { desktop: true, threads: [], projects: [], skipped: 0 }
  const row: LocalCodexThread = {
    id: 'fixture-id',
    title: '新标题\n  第二行',
    project: 'fixture-path',
    archived: false,
    updated: 1,
    activity: { state: 'done', at: 100 }
  }
  for (const [title, expected] of [
    [row.title, '新标题 第二行'],
    [row.id, undefined],
    [row.project, undefined],
    [' ', undefined]
  ] as const) {
    const targets = new Map()
    const [event] = newCodexNotifications(
      before,
      { ...before, threads: [{ ...row, title }] },
      50,
      targets
    )
    expect(targets.get(event.notificationId)?.title).toBe(expected)
  }
})
it('announces an asynchronous question once while the turn continues, then announces completion', () => {
  const list = (activity: LocalCodexThread['activity']): LocalCodexList => ({
    desktop: true,
    projects: [],
    skipped: 0,
    threads: [{ id: 'a', title: '', project: '', archived: false, updated: 1, activity }]
  })
  const working = list({ state: 'working', at: 1 })
  const asking = list({ state: 'working', at: 1, question: { id: 'q', at: 200 } })
  expect(newCodexNotifications(working, asking, 150).map((e) => e.agentState)).toEqual(['waiting'])
  expect(newCodexNotifications(asking, asking, 150)).toEqual([])
  const finished = list({ state: 'done', at: 300, question: { id: 'q', at: 200 } })
  expect(newCodexNotifications(asking, finished, 150).map((e) => e.agentState)).toEqual(['done'])
  expect(newCodexNotifications(asking, working, 150)).toEqual([])
  expect(
    newCodexNotifications(working, list({ state: 'done', at: 300 }), 150).map((e) => e.agentState)
  ).toEqual(['done'])
})
