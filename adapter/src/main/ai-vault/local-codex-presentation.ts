import type { LocalCodexPage } from '../../shared/ai-vault/contracts/local-codex-history'
import { asRecord } from './parsing/session-record-fields'

type Facts = NonNullable<LocalCodexPage['presentation']>
export function updatePresentation(facts: Facts, record: Record<string, unknown> | null) {
  const p = asRecord(record?.payload)
  if (!p) {
    return
  }
  if (record?.type === 'turn_context') {
    if (typeof p.model === 'string' && p.model.length <= 256) {
      if (facts.model !== p.model) {
        delete facts.tokens
      }
      facts.model = p.model
    }
    facts.effort = typeof p.effort === 'string' && p.effort.length <= 64 ? p.effort : undefined
  }
  if (p.type === 'context_compacted') {
    delete facts.tokens
  }
  if (record?.type !== 'event_msg' || p.type !== 'token_count') {
    return
  }
  const info = asRecord(p.info)
  const last = asRecord(info?.last_token_usage)
  const used = last?.total_tokens,
    limit = info?.model_context_window
  if (
    typeof used === 'number' &&
    Number.isSafeInteger(used) &&
    used >= 0 &&
    typeof limit === 'number' &&
    Number.isSafeInteger(limit) &&
    limit > 0
  ) {
    facts.tokens = { used, limit }
  }
}
