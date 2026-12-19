import { createHash, randomUUID } from 'node:crypto'
import { liveTarget, type Row, type Target } from './local-codex-live-request'
import type * as z from 'zod'
import {
  questionAnswerSchema,
  type QuestionAnswerStatus,
  type Interaction,
  type QuestionApi
} from '../../shared/ai-vault/contracts/local-codex-questions'
import { localCodexHistory } from './local-codex-reader'
import { encodeQuestionReply } from './local-codex-question-history'
import { sendLocalCodex, withVerifiedLocalCodex, type VerifiedLocalCodex } from './local-codex-send'

function keyOf(id: string, target: Target) {
  return createHash('sha256')
    .update(JSON.stringify([id, target]))
    .digest('hex')
}
function selection(row: Row, answer: z.output<typeof questionAnswerSchema>['answers'][number]) {
  const other = answer.other?.trim() || null
  if (
    (other && !row.allowOther) ||
    (!row.multiSelect && answer.indices.length > 1) ||
    new Set(answer.indices).size !== answer.indices.length
  ) {
    return null
  }
  const selected: string[] = []
  for (const i of answer.indices) {
    const option = row.options[i]
    if (!option) {
      return null
    }
    selected.push(option.label)
  }
  return selected.length || other ? { selected, other } : null
}
type Source = Pick<ReturnType<typeof localCodexHistory>, 'questionState'>
type Dependencies = {
  history: Source
  verify: typeof withVerifiedLocalCodex
  send: typeof sendLocalCodex
}
export function createQuestionApi({ history, verify, send }: Dependencies): QuestionApi {
  const held = new Map<string, string>()
  const sending = new Set<string>()
  async function read(id: string, queue?: Interaction['queue']): Promise<Target | null> {
    const { activity, questions } = await history.questionState(id)
    const turnId = activity.lifecycle?.turnId
    if (
      activity.lifecycle?.state === 'working' ||
      activity.state === 'waiting' ||
      activity.state === 'permission'
    ) {
      const live = await verify(id, turnId, async (peer) => {
        const target = liveTarget(id, peer.turnId, await peer.getRequests())
        if (queue && peer.getQueue) {
          queue.push(...(await peer.getQueue().catch(() => [])))
        }
        return target
      }).catch(() => null)
      if (live) {
        return live
      }
    }
    const first = questions.entries().next().value
    if (!first || !turnId || activity.lifecycle?.state === 'interrupted') {
      return null
    }
    const [requestId, items] = first
    const rows = items.map((q) => ({
      ...q,
      multiSelect: false,
      required: true as const,
      allowOther: true
    }))
    return { kind: 'async' as const, turnId, requestId, rows }
  }
  async function reply(
    id: string,
    key: string,
    peer: VerifiedLocalCodex,
    answers: NonNullable<ReturnType<typeof selection>>[]
  ): Promise<QuestionAnswerStatus> {
    const target = liveTarget(id, peer.turnId, await peer.getRequests())
    if (!target || keyOf(id, target) !== key) {
      return 'stale'
    }
    try {
      if (target.decision) {
        const response = target.decision.respond(answers)
        return (await peer.replyDecision?.(target.requestId, target.decision.expected, response))
          ? 'submitted'
          : 'stale'
      }
      if (target.kind === 'picker') {
        const first = answers[0]!
        const ok = await peer.replyWithOptionPickerResponse(target.requestId, {
          action: 'submit',
          selectedOptions: first.selected,
          freeformAnswer: first.other
        })
        return ok ? 'submitted' : 'stale'
      }
      const entries = target.rows.map((row, i) => {
        const a = answers[i]!
        return [row.id, { answers: a.other ? [...a.selected, a.other] : a.selected }]
      })
      return (await peer.replyWithUserInputResponse(target.requestId, {
        answers: Object.fromEntries(entries)
      }))
        ? 'submitted'
        : 'stale'
    } catch {
      return 'unknown'
    }
  }
  return {
    async current(id) {
      const queue: Interaction['queue'] = []
      const target = await read(id, queue)
      if (!target) {
        return { card: null, queue }
      }
      const key = keyOf(id, target)
      return {
        queue,
        card: {
          key,
          ...(target.decision?.approval ? { approval: target.decision.approval } : {}),
          questions: target.rows.map(({ id: _id, ...row }) => row),
          submitted: held.get(id) === key || sending.has(key)
        }
      }
    },
    async answer(raw) {
      const parsed = questionAnswerSchema.safeParse(raw)
      if (!parsed.success) {
        return 'invalid'
      }
      const { id, key, answers } = parsed.data
      if (held.get(id) === key || sending.has(key)) {
        return 'submitted'
      }
      sending.add(key)
      try {
        const target = await read(id)
        if (!target || keyOf(id, target) !== key) {
          return 'stale'
        }
        if (answers.length !== target.rows.length) {
          return 'invalid'
        }
        const approval = target.decision?.approval
        if (approval) {
          const index = answers[0]?.indices[0]
          if (
            index === undefined ||
            !parsed.data.decision ||
            approval.options[index]?.send !== parsed.data.decision
          ) {
            return 'invalid'
          }
        } else if (parsed.data.decision) {
          return 'invalid'
        }
        const values: NonNullable<ReturnType<typeof selection>>[] = []
        for (const [i, row] of target.rows.entries()) {
          const value = selection(row, answers[i]!)
          if (!value || (target.kind !== 'picker' && value.other && value.selected.length)) {
            return 'invalid'
          }
          values.push(value)
        }
        let status: QuestionAnswerStatus
        if (target.kind === 'async') {
          const latest = await history.questionState(id)
          const turn = latest.activity.lifecycle
          const remaining = latest.questions.get(String(target.requestId))
          if (
            !turn ||
            turn.turnId !== target.turnId ||
            turn.state === 'interrupted' ||
            !remaining ||
            remaining.length !== target.rows.length ||
            remaining.some(
              (q, index) =>
                q.id !== target.rows[index]?.id || q.question !== target.rows[index]?.question
            )
          ) {
            return 'stale'
          }
          const body = encodeQuestionReply(
            target.rows,
            values.map((v) => v.other ?? v.selected[0]!)
          )
          const result = await send(id, randomUUID(), body, {
            mode: turn.state === 'working' ? 'steer' : 'start',
            turnId: turn.turnId
          })
          status =
            result === 'started' || result === 'steered'
              ? 'submitted'
              : result === 'unknown'
                ? 'unknown'
                : result === 'offline'
                  ? 'offline'
                  : 'stale'
        } else {
          status = await verify(id, target.turnId, (peer) => reply(id, key, peer, values))
        }
        if (status === 'submitted' || status === 'unknown') {
          if (held.size >= 256) {
            held.delete(held.keys().next().value!)
          }
          held.set(id, key)
        }
        return status
      } catch {
        return 'offline'
      } finally {
        sending.delete(key)
      }
    }
  }
}
export const localQuestions = createQuestionApi({
  history: localCodexHistory(),
  verify: withVerifiedLocalCodex,
  send: sendLocalCodex
})
