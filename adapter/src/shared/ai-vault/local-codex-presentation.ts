import type { ModelChange, ModelSelection } from './contracts/local-codex-model'
import type { LocalCodexPage } from './contracts/local-codex-history'
import type { SessionOptionDescriptor } from '../native-chat/input/native-chat-session-options'
import { selectStructuredAgentContextUsage } from '../agent-session/conversation-context/structured-agent-session-context-usage'

export function interruptedCodexTurn(page?: LocalCodexPage) {
  const turn = page?.activity.lifecycle
  return page?.activity.state === 'interrupted' &&
    turn?.state === 'interrupted' &&
    turn.turnId === page.latestTurnId &&
    !page.hasQuestions &&
    !page.activity.compacting &&
    page.presentation?.modelStatus !== 'restricted'
    ? turn.turnId
    : undefined
}

export function localCodexUsage(facts?: LocalCodexPage['presentation']) {
  if (!facts?.tokens) {
    return null
  }
  const { used, limit } = facts.tokens
  const summary = selectStructuredAgentContextUsage([], {
    window: { tokens: limit, capturedAt: 0 },
    used: {
      kind: 'estimate',
      capturedAt: 0,
      usage: {
        inputTokens: used,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 0,
        outputTokens: 0
      }
    }
  })
  return (
    summary && {
      ...summary,
      ...(facts.contextReminder && { contextReminder: facts.contextReminder }),
      ...(facts.contextTurnWindow && { contextTurnWindow: facts.contextTurnWindow })
    }
  )
}
export function localCodexOptions(
  facts?: LocalCodexPage['presentation'],
  modelPlaceholder?: string
): SessionOptionDescriptor[] {
  const result: SessionOptionDescriptor[] = []
  const models = facts?.models ?? []
  const current = models.find((m) => m.model === facts?.model)
  for (const id of ['model', 'effort'] as const) {
    const value = facts?.[id]
    const choices =
      id === 'model'
        ? models.map((m) => ({ label: m.label, value: m.model }))
        : (current?.efforts ?? []).map((e) => ({ label: e, value: e }))
    const settable = choices.some((c) => c.value !== value)
    if (value && !choices.some((c) => c.value === value)) {
      choices.unshift({ label: value, value })
    }
    if (choices.length || (id === 'model' && modelPlaceholder)) {
      result.push({
        id,
        label: id === 'model' ? 'Model' : 'Reasoning effort',
        category: id === 'model' ? 'model' : 'thought_level',
        kind: {
          type: 'select',
          currentValue: value,
          choices,
          ...(id === 'model' && !value && modelPlaceholder ? { placeholder: modelPlaceholder } : {})
        },
        valueSource: 'reported',
        transport: 'agent-session',
        settable
      })
    }
  }
  const settings = facts?.settings
  function add(
    id: 'serviceTier' | 'interactionMode' | 'personality',
    label: string,
    choices: { value: string; label: string; description?: string }[]
  ) {
    const value = settings?.[id]
    if (!value || choices.length < 2) {
      return
    }
    result.push({
      id,
      label,
      category: 'mode',
      kind: { type: 'select', currentValue: value, choices },
      valueSource: 'reported',
      transport: 'agent-session',
      settable: true
    })
  }
  if (current?.modes) {
    add(
      'interactionMode',
      'Mode',
      current.modes.map((value) => ({ value, label: value === 'default' ? 'Build' : 'Plan' }))
    )
  }
  if (current?.tiers?.length) {
    add('serviceTier', 'Speed', [
      { value: 'default', label: 'Standard' },
      ...current.tiers.filter((t) => t.value !== 'default')
    ])
  }
  if (current?.supportsPersonality) {
    add('personality', 'Personality', [
      { value: 'none', label: 'Default' },
      { value: 'friendly', label: 'Friendly' },
      { value: 'pragmatic', label: 'Pragmatic' }
    ])
  }
  return result
}
export function localModelChange(
  id: string,
  facts: LocalCodexPage['presentation'],
  option: string,
  value: unknown
): ModelChange | null {
  if (
    (option !== 'model' &&
      option !== 'effort' &&
      option !== 'serviceTier' &&
      option !== 'interactionMode' &&
      option !== 'personality') ||
    typeof value !== 'string'
  ) {
    return null
  }
  const descriptor = localCodexOptions(facts).find((entry) => entry.id === option)
  if (
    !descriptor?.settable ||
    descriptor.kind.type !== 'select' ||
    !descriptor.kind.choices.some((choice) => choice.value === value)
  ) {
    return null
  }
  return {
    id,
    option,
    ...(option !== 'model' && option !== 'effort'
      ? { previousValue: facts?.settings?.[option] ?? null }
      : {}),
    value,
    previousModel: facts?.model ?? null,
    previousEffort: facts?.effort ?? null
  }
}
export function withModelSelection(
  facts: LocalCodexPage['presentation'],
  selection: ModelSelection
) {
  return {
    ...facts,
    model: selection.model,
    effort: selection.effort ?? undefined,
    settings: { ...facts?.settings, ...selection.settings }
  }
}
