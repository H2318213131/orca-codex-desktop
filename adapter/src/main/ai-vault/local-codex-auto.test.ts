import { expect, it } from 'vitest'
import { idleTurn } from './local-codex-auto'
import { compactRule, defaultRule } from '../../shared/ai-vault/local-codex-auto'
import type { LocalCodexThread } from '../../shared/ai-vault/contracts/local-codex-history'

it('waits for the later of the last edit and completion and never repeats a turn', () => {
  const row: LocalCodexThread = {
    id: 'test',
    project: 'demo',
    title: 'test',
    archived: false,
    updated: 5000,
    activity: {
      state: 'done',
      at: 7000,
      lifecycle: { state: 'completed', turnId: 'turn', timestamp: 7000 }
    }
  }
  const drafts = new Set<string>()
  const p = { at: 8000, drafts }
  expect(idleTurn(row, p, 17999, 10, 0)).toBeUndefined()
  expect(idleTurn(row, p, 18000, 10, 0)).toBe('turn')
  expect(idleTurn(row, { ...p, at: 0 }, 16999, 10, 0)).toBeUndefined()
  expect(idleTurn(row, { ...p, attempted: 'turn' }, 90000, 10, 0)).toBeUndefined()
  for (const state of ['working', 'waiting', 'permission', 'interrupted', 'failed'] as const) {
    expect(
      idleTurn({ ...row, activity: { ...row.activity, state } }, p, 90000, 10, 0)
    ).toBeUndefined()
  }
  const compacted: LocalCodexThread = { ...row, activity: { state: 'done', compacted: true } }
  expect(idleTurn(compacted, { ...p, turn: 'compressed' }, 90000, 10, 0)).toBeUndefined()
  expect(idleTurn(row, { ...p, attempted: 'prior' }, 90000, 10, 0)).toBe('turn')
  drafts.add('phone')
  expect(idleTurn(row, p, 90000, 10, 0)).toBeUndefined()
})
it('rejects invalid or ambiguous idle limits before saving a rule', () => {
  expect(compactRule.safeParse({ ...defaultRule, seconds: 0 }).success).toBe(false)
  expect(compactRule.safeParse({ ...defaultRule, threshold: 101 }).success).toBe(false)
  expect(compactRule.safeParse({ ...defaultRule, unit: 'tokens', threshold: 100000 }).success).toBe(
    true
  )
})
