import { expect, it } from 'vitest'
import { updateActiveCodex, withActiveCodex } from './local-codex-active'
import { codexActiveId } from '../../shared/ai-vault/local-codex-active'
import type {
  LocalCodexList,
  LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'

it('keeps accessible finishes until cleared and ignores a stale verdict when a new turn starts', () => {
  const row: LocalCodexThread = {
    id: 'one',
    title: 'Sample',
    project: 'Demo',
    updated: 10,
    archived: false,
    activity: { state: 'working' }
  }
  const list: LocalCodexList = {
    desktop: true,
    projects: [],
    skipped: 0,
    threads: [
      row,
      { ...row, id: 'hidden', access: 'restricted' },
      { ...row, id: 'archived', archived: true }
    ]
  }
  const empty = { worktrees: [], totalCount: 0, truncated: false }
  const read = () => withActiveCodex(empty, 100)
  let changes = 0
  const publish = (value?: LocalCodexList) =>
    updateActiveCodex(value, () => {
      changes++
    })
  try {
    publish(list)
    publish(list)
    expect(changes).toBe(1)
    const agents = read().worktrees[0].agents
    expect(agents).toHaveLength(1)
    expect(codexActiveId(agents[0].paneKey)).toBe('one')
    expect(agents[0].state).toBe('working')
    publish({
      ...list,
      threads: [{ ...row, activity: { state: 'working', question: { id: 'q', at: 12 } } }]
    })
    expect(changes).toBe(2)
    expect(read().worktrees[0].agents[0].state).toBe('waiting')
    publish({ ...list, threads: [{ ...row, activity: { state: 'done' } }] })
    const finish = {
      listed: true,
      status: 'done',
      clearable: true,
      unread: true,
      title: 'Sample',
      sortAt: 10
    } as const
    const publication = { publishedAt: 11, verdicts: { 'local-codex:one': finish } }
    const mobile = () => withActiveCodex(empty, 100, publication)
    expect(mobile().worktrees[0]).toMatchObject({
      status: 'done',
      agents: [{ state: 'done', activity: finish }]
    })
    expect(withActiveCodex(empty, 100, { publishedAt: 12, verdicts: {} })).toEqual(empty)
    expect(read()).toEqual(empty)
    publish(list)
    expect(mobile().worktrees[0].agents[0]).toMatchObject({ state: 'working', activity: undefined })
    publish()
    expect(mobile()).toEqual(empty)
    expect(read()).toEqual(empty)
  } finally {
    publish()
  }
})
