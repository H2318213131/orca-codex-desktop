import {
  localCodexModels,
  modelChange,
  modelSelection,
  resolveModelChange,
  type ModelSelection
} from '../../shared/ai-vault/contracts/local-codex-model'
import type { Call } from './local-codex-connection'
import { settings, verify } from './local-codex-verified'

export async function readModels(
  call: Call,
  id: string,
  thread: Record<string, unknown>,
  refresh = false
) {
  const { models, restricted } = await call('modelOptions', {
    threadId: id,
    attachedToThreadId: thread.attachedToThreadId,
    currentModel: typeof thread.model === 'string' ? thread.model : undefined,
    modelProvider: typeof thread.modelProvider === 'string' ? thread.modelProvider : undefined,
    refresh
  })
  if (restricted === true) {
    return { models: [], modelStatus: 'restricted' as const }
  }
  if (!Array.isArray(models)) {
    throw new Error('Missing Desktop model catalog')
  }
  const valid = models.flatMap((row) => {
    const parsed = localCodexModels.element.safeParse(row)
    return parsed.success ? [parsed.data] : []
  })
  if (models.length && !valid.length) {
    throw new Error('Invalid Desktop model catalog')
  }
  return { models: valid, ...(!valid.length ? { modelStatus: 'empty' as const } : {}) }
}

const changing = new Set<string>()
export async function setLocalCodexModel(input: unknown): Promise<ModelSelection | null> {
  const parsed = modelChange.safeParse(input)
  if (!parsed.success) {
    return null
  }
  const change = parsed.data,
    { id, previousModel, previousEffort } = change
  if (changing.has(id)) {
    return null
  }
  changing.add(id)
  try {
    const cfg = settings(),
      peer = await cfg.connect()
    try {
      const { thread } = await verify(cfg.home, id, peer.call)
      if (
        !thread ||
        (thread.model ?? null) !== previousModel ||
        (thread.effort ?? null) !== previousEffort
      ) {
        return null
      }
      const next = resolveModelChange(
        (await readModels(peer.call, id, thread, true)).models,
        change
      )
      if (!next) {
        return null
      }
      const result = await peer.call('setModel', {
        threadId: id,
        previousModel,
        previousEffort,
        previousValue: change.previousValue,
        ...next
      })
      return result.ok === true ? modelSelection.parse(result) : null
    } finally {
      peer.close()
    }
  } catch {
    return null
  } finally {
    changing.delete(id)
  }
}
