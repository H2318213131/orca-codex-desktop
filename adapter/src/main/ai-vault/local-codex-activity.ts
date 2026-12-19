import { readLocalLogTailRange } from './transcripts/local-log-tail-reader'
import { LOCAL_LOG_TAIL_CHUNK_BYTES } from '../../shared/file-content/local-log-tail-types'
import type { LocalCodexActivity } from '../../shared/ai-vault/contracts/local-codex-history'
import { asRecord } from './parsing/session-record-fields'
import { regular, type FileEntry } from './local-codex-files'

import { codexTurnLifecycleFromRecord } from '../native-chat/transcript-decoding/transcript-turn-lifecycle'
import { readTurnEnd } from '../../shared/agent-hook-listener/providers/codex/codex-turn-transcript'
import { isAgentStatusFresh } from '../../shared/agent-status/contracts/agent-status-freshness'
import { timestampMs } from './parsing/session-record-time'

type Evidence = LocalCodexActivity
export const unknownActivity: Evidence = { state: 'unconfirmed' }

export function savedEvent(previous: Evidence, record: Record<string, unknown> | null): Evidence {
  if (record?.type !== 'event_msg') {
    return previous
  }
  const event = asRecord(record.payload)
  if (!event) {
    return previous
  }
  const lifecycle = codexTurnLifecycleFromRecord(record, '')
  const turn = previous.lifecycle?.turnId
  if (lifecycle?.state !== 'working' && turn && event.turn_id && event.turn_id !== turn) {
    return previous
  }
  const stamp = timestampMs(record.timestamp)
  const at = Number.isFinite(stamp) ? stamp : previous.at
  const end = readTurnEnd(record)
  if (end?.end === 'failed' || event.type === 'task_failed') {
    return { state: 'failed', at }
  }
  if (lifecycle) {
    return { state: lifecycle.state === 'completed' ? 'done' : lifecycle.state, at, lifecycle }
  }
  if (event.type === 'exec_approval_request' || event.type === 'apply_patch_approval_request') {
    return { state: 'permission', at, lifecycle: previous.lifecycle }
  }
  if (event.type === 'request_user_input') {
    return { state: 'waiting', at, lifecycle: previous.lifecycle }
  }
  if (
    previous.lifecycle?.state === 'working' &&
    [
      'item_started',
      'item_completed',
      'exec_command_begin',
      'exec_command_end',
      'agent_message'
    ].includes(String(event.type))
  ) {
    return { state: 'working', at, lifecycle: previous.lifecycle }
  }
  return previous
}

export function savedActivity(evidence: Evidence, now = Date.now()): LocalCodexActivity {
  if (
    ['working', 'permission', 'waiting'].includes(evidence.state) &&
    (!evidence.at || !isAgentStatusFresh({ updatedAt: evidence.at }, now))
  ) {
    return { state: 'unverifiable', at: evidence.at }
  }
  return evidence
}

// Read only complete tail records. A partial first/last line cannot settle a turn.
export function createActivityReader() {
  const cache = new Map<string, { revision: string; evidence: Evidence }>()
  return async (file: FileEntry): Promise<LocalCodexActivity> => {
    if (file.path.endsWith('.zst')) {
      return unknownActivity
    }
    const cached = cache.get(file.path)
    if (cached?.revision === file.revision) {
      return savedActivity(cached.evidence)
    }
    const start = Math.max(0, Number(file.size) - LOCAL_LOG_TAIL_CHUNK_BYTES)
    const tail = await readLocalLogTailRange(file.path, start)
    if (tail.reset || tail.hasMore || (await regular(file.path)).revision !== file.revision) {
      return unknownActivity
    }
    const bytes = Buffer.from(tail.contentBase64, 'base64')
    let evidence: Evidence = unknownActivity
    const lines = bytes.toString('utf8').split('\n')
    for (let i = start ? 1 : 0; i < lines.length - 1; i++) {
      if (!lines[i].includes('event_msg')) {
        continue
      }
      try {
        evidence = savedEvent(evidence, asRecord(JSON.parse(lines[i])))
      } catch {
        continue
      }
    }
    if (cache.size >= 512) {
      cache.clear()
    }
    cache.set(file.path, { revision: file.revision, evidence })
    return savedActivity(evidence)
  }
}
