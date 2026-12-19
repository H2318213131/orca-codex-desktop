import type { NativeChatMessage } from '../native-chat-types'
import { isRootAgentJournalItem } from '../../agent-session/journal/agent-session-journal-producer'

export const MAX_REMINDER_TURNS = 20
export type ContextThresholds = { warning: number; critical: number; reminderTurns: number }
export const DEFAULT_CONTEXT_THRESHOLDS: ContextThresholds = {
  warning: 20,
  critical: 10,
  reminderTurns: 3
}
export function validContextThresholds(value: unknown): value is ContextThresholds {
  if (!value || typeof value !== 'object' || !('warning' in value) || !('critical' in value)) {
    return false
  }
  const { warning, critical } = value
  return (
    typeof warning === 'number' &&
    Number.isInteger(warning) &&
    warning <= 100 &&
    typeof critical === 'number' &&
    Number.isInteger(critical) &&
    critical >= 0 &&
    critical < warning &&
    'reminderTurns' in value &&
    typeof value.reminderTurns === 'number' &&
    Number.isInteger(value.reminderTurns) &&
    value.reminderTurns >= 1 &&
    value.reminderTurns <= MAX_REMINDER_TURNS
  )
}
export function contextThresholds(value: unknown): ContextThresholds {
  const migrated =
    value && typeof value === 'object' && !('reminderTurns' in value)
      ? { ...value, reminderTurns: DEFAULT_CONTEXT_THRESHOLDS.reminderTurns }
      : value
  return validContextThresholds(migrated) ? migrated : DEFAULT_CONTEXT_THRESHOLDS
}
export function contextRemaining(used: number): number {
  return Math.max(0, Math.min(100, 100 - used))
}
export function contextLevel(used: number, limits: ContextThresholds) {
  const left = contextRemaining(used)
  return left <= limits.critical ? 'critical' : left <= limits.warning ? 'warning' : 'normal'
}

export type ContextTurnHistory = { turn: string; compaction: string | null; left: number[] }
export function observeContextTurns(
  previous: ContextTurnHistory | undefined,
  messages: readonly NativeChatMessage[],
  remaining: number,
  turnKey: (message: NativeChatMessage) => string = (m) => m.turnId || m.id,
  previousOfficialTurn?: string,
  knownUserTurn?: string
): ContextTurnHistory | undefined {
  const ids: string[] = []
  let compaction: string | null = null
  for (const m of messages) {
    if (!isRootAgentJournalItem(m)) {
      continue
    }
    if (m.blocks.some((b) => b.type === 'text' && b.presentation === 'compaction')) {
      compaction = m.id
      ids.length = 0
    } else if (m.role === 'user' && m.source === 'transcript') {
      const id = turnKey(m)
      if (ids.at(-1) !== id) {
        ids.push(id)
      }
    }
  }
  const turn = knownUserTurn ?? ids.at(-1) ?? compaction
  if (!turn) {
    return previous
  }
  const reset = !!compaction && previous?.compaction !== compaction
  const left = reset ? [] : (previous?.left ?? [])
  const compactKey = compaction ?? previous?.compaction ?? null
  if (!reset && previous?.turn === turn) {
    if (left.at(-1) === remaining) {
      return previous
    }
    return {
      turn,
      compaction: compactKey,
      left: [...left.slice(0, -1).map((value) => Math.max(value, remaining)), remaining]
    }
  }
  // A page can contain history from before the warning; only observed successive user turns count.
  const adjacent =
    previous &&
    (previousOfficialTurn === previous.turn ||
      ids.at(-2) === previous.turn ||
      (compaction === previous.turn && ids.length === 1))
  return {
    turn,
    compaction: compactKey,
    left: [...(adjacent && !reset ? left.slice(-MAX_REMINDER_TURNS) : []), remaining]
  }
}
export function contextReminderCeiling(history: ContextTurnHistory | undefined) {
  const samples = DEFAULT_CONTEXT_THRESHOLDS.reminderTurns + 1
  return history && history.left.length >= samples
    ? Math.max(...history.left.slice(-samples))
    : undefined
}
export type ContextReminderFacts = {
  contextTurnWindow?: { turn: string; left: number[] }
  contextReminder?: { turn: string; ceiling: number }
}
export function contextSendWarning(
  usage: (ContextReminderFacts & { percentage: number }) | null | undefined,
  limits: ContextThresholds
) {
  if (!usage || contextLevel(usage.percentage, limits) === 'normal') {
    return null
  }
  const turn = contextReminderTurn(usage, limits)
  return turn
    ? { turn, turns: limits.reminderTurns, percent: Math.round(contextRemaining(usage.percentage)) }
    : null
}
export function contextReminderTurn(
  usage: ContextReminderFacts,
  limits: ContextThresholds
): string | undefined {
  const window = usage.contextTurnWindow
  if (window) {
    const samples = limits.reminderTurns + 1
    return window.left.length >= samples &&
      window.left.slice(-samples).every((left) => left <= limits.warning)
      ? window.turn
      : undefined
  }
  const legacy = usage.contextReminder
  return limits.reminderTurns === DEFAULT_CONTEXT_THRESHOLDS.reminderTurns &&
    legacy &&
    legacy.ceiling <= limits.warning
    ? legacy.turn
    : undefined
}
