import { observeHistory } from './local-codex-observer'
import {
  questionAnswer,
  type QuestionApi,
  type Interaction,
  type QuestionAnswerStatus
} from './contracts/local-codex-questions'
import type { AskAnswerSelection } from '../native-chat/input/questions/native-chat-ask-answer'
import type { LocalCodexHistoryApi, LocalCodexSendResult } from './contracts/local-codex-history'
import { createNonSecureContextUuid } from '../identifiers/non-secure-context-uuid'

type QueueRow = Interaction['queue'][number]
function sameEntry(a: QueueRow, b: QueueRow) {
  return a.messageId === b.messageId && a.turnId === b.turnId && a.revision === b.revision
}
export function promotionNotice(result: LocalCodexSendResult, zh: boolean) {
  if (result === 'steered') {
    return zh ? '已转为当前回合的引导' : 'Sent to the current turn'
  }
  if (result === 'unknown') {
    return zh
      ? '引导结果待核对，请在 Codex 中检查当前回合和队列'
      : 'Check the current turn and queue in Codex before retrying.'
  }
  if (result === 'offline') {
    return zh ? '无法连接 Codex 桌面端' : 'Codex Desktop is offline'
  }
  return zh
    ? '队列或当前回合已变化，请核对最新状态'
    : 'The queue or turn changed. Check its current state.'
}

type View = Interaction & {
  promoting?: string
  held?: QueueRow
  busy: boolean
  collapsed: boolean
  status?: QuestionAnswerStatus
}

// Both clients keep the same card while polling, so a refresh cannot reset an unfinished answer.
export function questionView(api: QuestionApi, id: string, enabled = true) {
  let view: View = { card: null, queue: [], busy: false, collapsed: false }
  const listeners = new Set<() => void>()
  let stop: (() => void) | undefined
  let generation = 0
  function publish(next: View) {
    view = next
    for (const listener of listeners) {
      listener()
    }
  }
  async function refresh(current: () => boolean) {
    if (view.busy || view.promoting || globalThis.document?.hidden) {
      return
    }
    const version = generation
    try {
      const { card, queue } = await api.current(id)
      if (!current() || version !== generation) {
        return
      }
      if (card?.key !== view.card?.key) {
        publish({
          card,
          queue,
          collapsed: false,
          busy: false,
          status: card?.submitted ? 'submitted' : undefined
        })
      } else if (card?.submitted && !view.status) {
        publish({ ...view, queue, status: 'submitted' })
      } else if (JSON.stringify(queue) !== JSON.stringify(view.queue)) {
        publish({ ...view, queue })
      }
    } catch {
      if (current() && version === generation && view.card && !view.status) {
        publish({ ...view, status: 'offline' })
      }
    }
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (enabled) {
        stop ??= observeHistory(3500, refresh)
      }
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          stop?.()
          stop = undefined
        }
      }
    },
    snapshot: () => view,
    canPromote: (row: QueueRow) =>
      !!row.turnId &&
      !!row.revision &&
      !view.promoting &&
      (!view.held || !sameEntry(view.held, row)),
    async promote(
      row: QueueRow,
      send: NonNullable<LocalCodexHistoryApi['send']>
    ): Promise<LocalCodexSendResult> {
      const { messageId, turnId, revision } = row
      if (
        !turnId ||
        !revision ||
        view.promoting ||
        view.card ||
        !view.queue.some((item) => sameEntry(item, row)) ||
        (view.held && sameEntry(view.held, row))
      ) {
        return 'unavailable'
      }
      generation++
      publish({ ...view, promoting: messageId })
      let result: LocalCodexSendResult
      try {
        result = await send(id, createNonSecureContextUuid(), '', {
          mode: 'promote',
          messageId,
          turnId,
          revision
        })
      } catch {
        result = 'unknown'
      }
      publish({
        ...view,
        promoting: undefined,
        held: result === 'unknown' || result === 'steered' ? row : view.held,
        queue:
          result === 'steered' ? view.queue.filter((item) => !sameEntry(item, row)) : view.queue
      })
      void refresh(() => listeners.size > 0)
      return result
    },
    collapse: (collapsed: boolean) => publish({ ...view, collapsed }),
    async answer(key: string, selections: AskAnswerSelection[]) {
      if (
        view.card?.key !== key ||
        view.busy ||
        view.status === 'submitted' ||
        view.status === 'unknown'
      ) {
        return false
      }
      generation++
      const selected = selections[0]?.indices[0]
      const input = questionAnswer(id, key, selections)
      if (view.card.approval && selected !== undefined) {
        input.decision = view.card.approval.options[selected]?.send
      }
      publish({ ...view, busy: true, status: undefined })
      const status = await api.answer(input).catch(() => 'unknown' as const)
      publish({ ...view, busy: false, status })
      void refresh(() => listeners.size > 0)
      return status === 'submitted'
    }
  }
}
