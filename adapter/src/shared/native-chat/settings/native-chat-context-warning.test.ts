import { expect, it } from 'vitest'
import {
  contextLevel,
  contextReminderCeiling,
  contextReminderTurn,
  MAX_REMINDER_TURNS,
  validContextThresholds,
  contextThresholds,
  DEFAULT_CONTEXT_THRESHOLDS,
  observeContextTurns
} from './native-chat-context-warning'
import type { NativeChatMessage } from '../native-chat-types'
const prompt = (id: string): NativeChatMessage => ({
  id,
  turnId: id,
  source: 'transcript',
  role: 'user',
  timestamp: 0,
  blocks: [{ type: 'text', text: 'fixture' }]
})
const compact: NativeChatMessage = {
  ...prompt('compacted'),
  role: 'assistant',
  blocks: [{ type: 'text', text: 'Context compacted', presentation: 'compaction' }]
}
it('only counts distinct consecutive observed user turns after a warning, and rearms after compaction or recovery', () => {
  const messages = [prompt('before'), prompt('one')]
  let state = observeContextTurns(undefined, messages, 20)
  expect(state?.left).toEqual([20])
  for (const id of ['two', 'three', 'four']) {
    const previous = state
    state = observeContextTurns(state, messages, 19)
    expect(state?.left.length).toBe(previous?.left.length)
    messages.push(prompt(id))
    state = observeContextTurns(state, messages, 18)
  }
  expect(contextReminderCeiling(state)).toBe(19)
  state = observeContextTurns(state, messages, 40)
  state = observeContextTurns(state, messages, 12)
  expect(contextReminderCeiling(state)).toBe(40)
  state = observeContextTurns(state, [...messages, compact], 12)
  expect(state?.left).toEqual([12])
  expect(contextReminderCeiling(state)).toBeUndefined()
})
it('uses inclusive remaining percentages and restores defaults for invalid stored settings', () => {
  const limits = contextThresholds({ warning: 35, critical: 7 })
  expect(limits).toEqual({ warning: 35, critical: 7, reminderTurns: 3 })
  expect([64, 65, 92, 93, 101].map((used) => contextLevel(used, limits))).toEqual([
    'normal',
    'warning',
    'warning',
    'critical',
    'critical'
  ])
  expect(contextThresholds({ warning: 10, critical: 20 })).toEqual(DEFAULT_CONTEXT_THRESHOLDS)
  for (const reminderTurns of [0, 1.5, MAX_REMINDER_TURNS + 1]) {
    expect(validContextThresholds({ ...limits, reminderTurns })).toBe(false)
  }
})
it('re-evaluates the same observed turns when the reminder delay changes', () => {
  const messages = [prompt('baseline')]
  let history = observeContextTurns(undefined, messages, 20)
  for (let i = 1; i <= MAX_REMINDER_TURNS + 1; i++) {
    messages.push(prompt(String(i)))
    history = observeContextTurns(history, messages, 18)
    for (const n of [1, 3, 5, MAX_REMINDER_TURNS]) {
      expect(
        contextReminderTurn(
          { contextTurnWindow: history },
          { ...DEFAULT_CONTEXT_THRESHOLDS, reminderTurns: n }
        )
      ).toBe(i >= n ? String(i) : undefined)
    }
  }
  expect(history?.left.length).toBe(MAX_REMINDER_TURNS + 1)
  history = observeContextTurns(history, [...messages, compact], 9)
  expect(
    contextReminderTurn(
      { contextTurnWindow: history },
      { ...DEFAULT_CONTEXT_THRESHOLDS, reminderTurns: 1 }
    )
  ).toBeUndefined()
})
