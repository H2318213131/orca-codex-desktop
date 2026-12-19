import { details, threadGoal } from '../../shared/ai-vault/contracts/local-codex-details'
import { nextTurnSettings } from '../../shared/ai-vault/contracts/local-codex-model'
import { codexProviderRetryRowBody } from '../codex/structured/journal/codex-provider-retry-row'
import type { AgentJournalItemBody } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { CodexThreadItem } from '../codex/structured/items/codex-thread-item-identity'
import type { Call } from './local-codex-connection'
import { agentSessionCompactionRow } from '../../shared/agent-session/conversation-context/agent-session-compaction'
import type { DesktopPreviews } from './local-codex-previews'
import { codexImageItemBody } from '../codex/structured/items/codex-image-item-translation'
import { createHash } from 'node:crypto'
import type {
  LocalCodexActivity,
  LocalCodexPage
} from '../../shared/ai-vault/contracts/local-codex-history'
import { projectStructuredItemToNativeChat } from '../../shared/agent-session/view/structured-agent-session-projection'
import { readCodexThreadItem } from '../codex/structured/items/codex-thread-item-identity'
import { codexItemBody } from '../codex/structured/items/codex-structured-item-translation'
import { displayBlocks } from './local-codex-message'
import {
  observeQuestions,
  readableQuestionMessage,
  type PendingQuestions
} from './local-codex-question-history'
import { asRecord } from './parsing/session-record-fields'
import { unavailable } from './local-codex-files'

type Row = Record<string, unknown>
function progressBody(
  item: CodexThreadItem,
  activity: LocalCodexActivity
): AgentJournalItemBody | null {
  if (item.type === 'orcaPlan') {
    return {
      kind: 'tool-call',
      name: 'update_plan',
      state: 'completed',
      callId: item.id,
      input: { plan: item.plan, explanation: item.explanation }
    }
  }
  if (item.type !== 'orcaError' || typeof item.message !== 'string') {
    return null
  }
  if (item.willRetry) {
    return activity.state === 'working'
      ? codexProviderRetryRowBody({ willRetry: true, error: { message: item.message } })
      : null
  }
  return { kind: 'status', tone: 'error', text: item.message }
}
export function nativeActivity(status: Row, turn: Row | null, updated: number): LocalCodexActivity {
  const active = status.type === 'active'
  const flags = Array.isArray(status.activeFlags) ? status.activeFlags : []
  const turnId = typeof turn?.id === 'string' ? turn.id : ''
  const timestamp = active ? turn?.startedAt : turn?.completedAt
  const at = typeof timestamp === 'number' ? timestamp * 1000 : updated
  if (active) {
    const state = flags.includes('waitingOnApproval')
      ? 'permission'
      : flags.includes('waitingOnUserInput')
        ? 'waiting'
        : 'working'
    return {
      state,
      at: state === 'working' ? at : updated,
      ...(turnId && turn?.status === 'inProgress'
        ? { lifecycle: { state: 'working', turnId, timestamp: at } }
        : {})
    }
  }
  if (status.type === 'systemError' || turn?.status === 'failed') {
    return { state: 'failed', at }
  }
  if (turnId && (turn?.status === 'completed' || turn?.status === 'interrupted')) {
    const state = turn.status
    return {
      state: state === 'completed' ? 'done' : 'interrupted',
      at,
      lifecycle: { state, turnId, timestamp: at }
    }
  }
  return { state: status.type === 'idle' ? 'idle' : 'unconfirmed', at: updated }
}

function presentation(value: unknown): LocalCodexPage['presentation'] {
  const { model, effort, used, limit, details: raw } = asRecord(value) ?? {}
  return {
    settings: nextTurnSettings.safeParse(asRecord(value)?.settings).data,
    canRewind: asRecord(value)?.canRewind === true,
    goal: threadGoal.nullable().safeParse(asRecord(value)?.goal).data,
    ...(raw ? { details: details.safeParse(raw).data } : {}),
    ...(typeof model === 'string' ? { model } : {}),
    ...(typeof effort === 'string' ? { effort } : {}),
    ...(typeof used === 'number' && used >= 0 && typeof limit === 'number' && limit > 0
      ? { tokens: { used, limit } }
      : {})
  }
}
export function projectPage(
  result: Row,
  activity: LocalCodexActivity,
  turn: Row | null,
  previews?: DesktopPreviews,
  catalogOptions?: Pick<NonNullable<LocalCodexPage['presentation']>, 'models' | 'modelStatus'>,
  sizes?: Map<string, { before?: number; after?: number }>,
  title?: string,
  idleQueue?: LocalCodexPage['idleQueue']
) {
  if (!Array.isArray(result.data)) {
    throw unavailable()
  }
  const questions: PendingQuestions = new Map()
  const deliveries: LocalCodexPage['deliveries'] = {}
  const messages: LocalCodexPage['messages'] = []
  const itemIds: string[] = []
  let partial = result.partial === true
  const rows = result.data.toReversed()
  if (
    activity.state === 'done' &&
    turn?.status === 'completed' &&
    rows.some(
      (row) =>
        row?.turnId === turn.id &&
        row.item?.type === 'contextCompaction' &&
        row.item.completed !== false
    )
  ) {
    activity = { ...activity, compacting: false, compacted: true }
  }
  if (
    turn?.status === 'failed' &&
    typeof turn.error === 'string' &&
    rows.some((row) => row?.turnId === turn.id) &&
    !rows.some((row) => row?.item?.type === 'orcaError' && !row.item.willRetry)
  ) {
    rows.push({
      turnId: turn.id,
      item: { id: 'orca-error', type: 'orcaError', message: turn.error }
    })
  }
  for (const raw of rows) {
    const row = asRecord(raw),
      item = readCodexThreadItem(row?.item)
    if (!row || !item || typeof row.turnId !== 'string') {
      continue
    }
    if (
      item.type === 'contextCompaction' &&
      (item.completed === false || (row.turnId === turn?.id && turn.status !== 'completed'))
    ) {
      continue
    }
    const progress = item.type === 'orcaPlan' || item.type === 'orcaError'
    if (progress && row.turnId !== turn?.id) {
      continue
    }
    itemIds.push(`${row.turnId}/${item.id}`)
    const current = row.turnId === turn?.id
    if (item.type === 'userMessage') {
      if (typeof item.clientId === 'string') {
        const outcome = current ? turn?.status : null
        deliveries[item.clientId] =
          outcome === 'completed' || outcome === 'failed' || outcome === 'interrupted'
            ? outcome
            : 'received'
      }
      if (current) {
        observeQuestions(questions, {
          payload: { type: 'item_completed', item: { ...item, type: 'UserMessage' } }
        })
      }
    }
    if (
      current &&
      item.type === 'agentMessage' &&
      item.delivery === 'async' &&
      Array.isArray(item.questions)
    ) {
      const rows = item.questions
      observeQuestions(questions, {
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'request_user_input_async',
          call_id: item.id,
          arguments: { questions: rows }
        }
      })
    }
    const preview = previews?.get(raw)
    const size = sizes?.get(row.turnId)
    const body = progress
      ? progressBody(item, activity)
      : item.type === 'contextCompaction'
        ? agentSessionCompactionRow(size?.before, size?.after)
        : preview?.url
          ? codexImageItemBody(item, preview.url)
          : codexItemBody(item)
    if (!body) {
      continue
    }
    if (preview?.blocks && body.kind === 'message') {
      body.blocks = preview.blocks
    }
    const observedAt = typeof row.startedAtMs === 'number' ? row.startedAtMs : 0
    const itemId = `${row.turnId}/${item.id}`
    const revision = createHash('sha256').update(JSON.stringify(body)).digest().readUInt32BE(0)
    const message = projectStructuredItemToNativeChat({
      itemId,
      revision,
      sequence: messages.length + 1,
      observedAt,
      body
    })
    if (message) {
      const displayed = displayBlocks(message.blocks, message.role === 'user' || !!preview)
      partial ||= displayed.partial
      messages.push(readableQuestionMessage({ ...message, id: itemId, blocks: displayed.blocks }))
    }
  }
  if (activity.state === 'failed' || activity.state === 'interrupted') {
    questions.clear()
  }
  const content = {
    idleQueue,
    title,
    latestTurnId: typeof turn?.id === 'string' ? turn.id : undefined,
    canContinue: activity.state === 'interrupted' && turn?.canContinue === true,
    messages,
    itemIds,
    activity,
    deliveries,
    presentation: { ...presentation(result.presentation), ...catalogOptions },
    partial,
    hasQuestions: questions.size > 0
  }
  const revision = createHash('sha256').update(JSON.stringify(content)).digest('hex')
  const page: LocalCodexPage = { ...content, revision, older: null }
  return { questions, page }
}
export async function lastTurn(call: Call, id: string, observe = false, includePrevious = false) {
  const result = await call('thread/turns/list', {
    threadId: id,
    sortDirection: 'desc',
    itemsView: 'summary',
    ...(observe ? { observe: true } : {}),
    limit: includePrevious ? 2 : 1
  })
  if (!Array.isArray(result.data)) {
    throw unavailable()
  }
  const latest = asRecord(result.data[0])
  const previous = includePrevious ? asRecord(result.data[1])?.id : undefined
  return latest && typeof previous === 'string' ? { ...latest, previousTurnId: previous } : latest
}
export function catalogActivity(
  status: Row,
  turn: Row | null,
  updated: number,
  previous?: LocalCodexActivity
) {
  const activity = nativeActivity(status, turn, updated)
  if (activity.state === 'done' && turn?.compacted === true) {
    activity.compacted = true
  }
  const active = status.type === 'active'
  if (active && activity.state !== 'working') {
    const same =
      previous?.state === activity.state &&
      previous.lifecycle?.turnId === activity.lifecycle?.turnId
    activity.at = same ? previous.at : Date.now()
  }
  const question = asRecord(turn?.question)
  if (typeof question?.id === 'string' && (active || turn?.status === 'completed')) {
    const prior = previous?.question
    const fallback = prior?.id === question.id ? prior.at : active ? Date.now() : updated
    const at = typeof question.at === 'number' && question.at > 0 ? question.at : fallback
    activity.question = {
      id: question.id,
      at,
      ...(question.continued === true ? { continued: true } : {})
    }
  }
  return activity
}
