import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { desktopApproval } from './local-codex-approvals'
import type { QuestionCard } from '../../shared/ai-vault/contracts/local-codex-questions'
const text = lazyZodSchema(() => z.string().min(1).max(16000))
const option = lazyZodSchema(() => z.object({ label: text, description: z.string().nullish() }))
const options = lazyZodSchema(() => z.array(option).max(64))
const request = lazyZodSchema(() =>
  z.object({
    id: z.union([z.string().min(1), z.int()]),
    method: z.string(),
    params: z.looseObject({
      threadId: z.string(),
      turnId: z.string(),
      isSecret: z.literal(false).optional()
    })
  })
)
const input = lazyZodSchema(() =>
  z.object({
    questions: z
      .array(
        z.object({
          id: text,
          question: text,
          header: z.string().optional(),
          options: options.nullish(),
          isOther: z.boolean().optional(),
          isSecret: z.literal(false).optional()
        })
      )
      .min(1)
      .max(64)
  })
)
const picker = lazyZodSchema(() =>
  z.object({ question: text, options, allowMultiple: z.boolean().optional() })
)
export type Row = QuestionCard['questions'][number] & { id: string }
export type Target = {
  kind: 'input' | 'picker' | 'async' | 'decision'
  decision?: NonNullable<ReturnType<typeof desktopApproval>>
  requestId: string | number
  turnId: string
  rows: Row[]
}
function labels(values: z.output<typeof options>) {
  return values.map(({ label, description }) => (description ? { label, description } : { label }))
}
export function liveTarget(
  id: string,
  turnId: string,
  requests: Record<string, unknown>[]
): Target | null {
  for (const raw of requests) {
    const parsed = request.safeParse(raw)
    if (!parsed.success) {
      continue
    }
    const { id: requestId, method, params } = parsed.data
    if (params.threadId !== id || params.turnId !== turnId) {
      continue
    }
    const decision = desktopApproval(method, params, raw.params)
    if (decision) {
      return { kind: 'decision', decision, requestId, turnId, rows: decision.rows }
    }
    if (method === 'item/tool/requestUserInput') {
      const form = input.safeParse(params)
      if (!form.success) {
        continue
      }
      const rows = form.data.questions.map((q) => ({
        id: q.id,
        question: q.question,
        header: q.header,
        options: labels(q.options ?? []),
        multiSelect: false,
        required: true as const,
        allowOther: !!q.isOther || !q.options?.length
      }))
      if (new Set(rows.map((row) => row.id)).size !== rows.length) {
        continue
      }
      return { kind: 'input', requestId, turnId, rows }
    }
    if (method === 'item/tool/requestOptionPicker') {
      const form = picker.safeParse(params)
      if (!form.success) {
        continue
      }
      const q = form.data
      return {
        kind: 'picker',
        requestId,
        turnId,
        rows: [
          {
            id: 'picker',
            question: q.question,
            options: labels(q.options),
            multiSelect: !!q.allowMultiple,
            required: true,
            allowOther: true
          }
        ]
      }
    }
  }
  return null
}
