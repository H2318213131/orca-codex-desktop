import { expect, it, vi } from 'vitest'
import { projectCodexAgents } from '../../native-chat/local-codex-agents'
import { codexActivityThreads } from './local-codex-activity'
import type { LocalCodexThread } from '../../../../../shared/ai-vault/contracts/local-codex-history'

it('restores a confirmed finish only for the same accessible catalog revision and clears only that turn', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k),
    setItem: (k: string, v: string) => data.set(k, v)
  })
  try {
    const row: LocalCodexThread = {
      id: 'a',
      project: 'Private project',
      title: 'Private title',
      updated: 100,
      archived: false,
      activity: { state: 'done', at: 100 }
    }
    const cards = (patch: Partial<LocalCodexThread>) =>
      projectCodexAgents(
        { desktop: true, skipped: 0, projects: [], threads: [{ ...row, ...patch }] },
        new Set(['a'])
      )
    const cold = { activity: { state: 'idle' as const } }
    expect(cards(cold)).toHaveLength(0)
    expect(cards({})[0].bucket).toBe('done')
    expect([...data.values()].join('')).not.toContain('Private')
    expect(cards({ ...cold, access: 'unavailable' })).toHaveLength(0)
    expect(cards({ ...cold, archived: true })).toHaveLength(0)
    expect(cards(cold)[0].finishedAt).toBe(100)
    const cutoff = { 'local-codex:a': 105 }
    expect(codexActivityThreads(cards(cold), cutoff, false)).toHaveLength(0)
    expect(cards({ ...cold, updated: 108 })).toHaveLength(0)
    const next = cards({ updated: 110, activity: { state: 'done', at: 110 } })
    const [thread] = codexActivityThreads(next, cutoff, false)
    expect(thread).toMatchObject({
      paneKey: 'local-codex:a',
      paneTitle: 'Private title',
      latestTimestamp: 110,
      unread: true
    })
    expect(cards({ updated: 110, activity: { state: 'working' } })[0].bucket).toBe('working')
    expect(cards({ ...cold, updated: 110 })).toHaveLength(0)
  } finally {
    vi.unstubAllGlobals()
  }
})
