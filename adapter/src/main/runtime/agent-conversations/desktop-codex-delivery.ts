import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type {
  AgentSendReceipt,
  AgentSendResult,
  AgentWaitVerdict
} from '../../../shared/agent-conversations/agent-conversation-contracts'
import {
  contextThresholds,
  contextReminderTurn
} from '../../../shared/native-chat/settings/native-chat-context-warning'
import { visibleCodexState } from '../../../shared/ai-vault/contracts/local-codex-history'
import { codexCollaboration, type DesktopBinding } from '../../ai-vault/local-codex-collaboration'
import { localCodexHistory } from '../../ai-vault/local-codex-reader'
import { lastTurn, catalogActivity } from '../../ai-vault/local-codex-native-page'
import { createDesktopSender } from '../../ai-vault/local-codex-send'
import { settings, uuid } from '../../ai-vault/local-codex-verified'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import { desktopAgent, requireDesktopAgent } from './desktop-codex-agent'
import type { RpcContext } from '../rpc/core'

function refused(message: string): AgentSendResult {
  return { status: 'refused', code: 'agent_unavailable', message }
}

export async function desktopTurnForSend(binding: DesktopBinding, thresholds: unknown) {
  const page = await codexCollaboration.read(binding, () =>
    localCodexHistory().read(binding.thread)
  )
  const limits = contextThresholds(thresholds)
  if (page.presentation && contextReminderTurn(page.presentation, limits)) {
    return { error: 'Review the context warning in Orca before sending.' } as const
  }
  const state = visibleCodexState(page.activity)
  const current = page.latestTurnId
  if (
    !current ||
    page.hasQuestions ||
    page.activity.compacting ||
    page.presentation?.modelStatus === 'restricted' ||
    (state !== 'working' && state !== 'done')
  ) {
    return {
      error: 'Resolve pending questions or resume the interrupted chat in Codex Desktop first.'
    } as const
  }
  return { state, current } as const
}

export async function sendDesktopAgent(
  ctx: RpcContext,
  request: { id: string; text: string; now?: boolean },
  mutation: NonNullable<RpcContext['orchestrationMutation']>,
  body: AgentJournalMessageItem
): Promise<AgentSendResult | null> {
  const binding = requireDesktopAgent(ctx, request.id)
  const sessionId = binding.session
  const cfg = settings()
  const { error, state, current } = await desktopTurnForSend(
    binding,
    ctx.runtime.requireStore().getSettings().nativeChatContextThresholds
  )
  if (error !== undefined) {
    return refused(error)
  }
  const action =
    state === 'done'
      ? { mode: 'start' as const, turnId: current }
      : request.now
        ? { mode: 'steer' as const, turnId: current }
        : { mode: 'queue' as const }
  const operationId = randomUUID()
  const chat = {
    sessionId,
    operationId,
    epoch: 'desktop',
    fence: 0,
    fingerprint: agentSessionSendBodyFingerprint(sessionId, body)
  }
  ctx.checkpointMutationReceipt?.({ v: 1, kind: 'chat', orcaSessionId: sessionId, chat })
  let target = action.mode === 'steer' ? current : undefined
  const send = createDesktopSender(cfg.home, cfg.receipts, cfg.connect, {
    cwd: binding.cwd,
    check: () => {
      codexCollaboration.check(binding)
      if (ctx.signal?.aborted) {
        throw new Error('Cancelled')
      }
      ctx.markMutationEffectPossible?.()
    },
    onTurn: (id) => {
      target = id
    }
  })
  const outcome = await send(binding.thread, operationId, request.text, action)
  if (outcome === 'unknown') {
    return null
  }
  if (outcome !== 'started' && outcome !== 'steered' && outcome !== 'queued') {
    return refused('Codex Desktop did not accept this message. Check the chat in Orca.')
  }
  return {
    status: 'accepted',
    receipt: {
      v: 1,
      kind: 'chat',
      orcaSessionId: sessionId,
      requestId: mutation.requestId,
      delivery: outcome === 'queued' ? 'admitted_queued' : 'admitted_submitted',
      chat: { ...chat, epoch: `${outcome}:${target ?? ''}` }
    }
  }
}

export async function waitDesktopAgent(
  ctx: RpcContext,
  receipt: AgentSendReceipt,
  deadline: number
): Promise<AgentWaitVerdict> {
  const binding = desktopAgent(ctx, receipt.orcaSessionId)
  if (!binding || binding.session !== receipt.chat.sessionId) {
    return { status: 'fenced', reason: 'collaboration_ended' }
  }
  const [mode, ack] = receipt.chat.epoch.split(':')
  if (
    !mode ||
    !['started', 'steered', 'queued'].includes(mode) ||
    (mode !== 'queued' && (!ack || !uuid.test(ack)))
  ) {
    return { status: 'unproven', reason: 'receipt_unreadable' }
  }
  let target = ack
  try {
    while (!ctx.signal?.aborted) {
      const result = await codexCollaboration.read(
        binding,
        async (call, { status }): Promise<AgentWaitVerdict> => {
          const turn = await lastTurn(call, binding.thread)
          if (!target) {
            const items = await call('thread/items/list', {
              threadId: binding.thread,
              sortDirection: 'desc',
              limit: 60
            })
            const match =
              Array.isArray(items.data) &&
              items.data.map(asRecord).find((row) => {
                const item = asRecord(row?.item)
                return item?.type === 'userMessage' && item.clientId === receipt.chat.operationId
              })
            if (match && typeof match.turnId === 'string') {
              target = match.turnId
            }
            if (!target) {
              return { status: 'timed_out', stage: 'queued' }
            }
          }
          if (!turn || turn.id !== target) {
            return { status: 'unproven', reason: 'turn_changed' }
          }
          const state = visibleCodexState(catalogActivity(status, turn, 0))
          if (state === 'waiting' || state === 'permission') {
            return {
              status: 'timed_out',
              stage: 'turn_running',
              blockedOn: state === 'waiting' ? 'question' : 'permission'
            }
          }
          const ownership = mode === 'steered' ? 'shared' : 'own'
          switch (turn.status) {
            case 'completed':
              return { status: 'done', turn: ownership, outcome: 'success' }
            case 'failed':
              return { status: 'done', turn: ownership, outcome: 'failure' }
            case 'interrupted':
              return { status: 'done', turn: ownership, outcome: 'cancellation' }
            case 'inProgress':
              return { status: 'timed_out', stage: 'turn_running' }
            default:
              return { status: 'unproven', reason: 'unknown_turn' }
          }
        }
      )
      const remaining = deadline - Date.now()
      if (result.status !== 'timed_out' || remaining <= 0) {
        return result
      }
      await delay(Math.min(1500, remaining), undefined, { signal: ctx.signal })
    }
  } catch {
    if (!desktopAgent(ctx, receipt.orcaSessionId)) {
      return { status: 'fenced', reason: 'collaboration_ended' }
    }
  }
  return { status: 'unproven', reason: 'desktop_unavailable' }
}
