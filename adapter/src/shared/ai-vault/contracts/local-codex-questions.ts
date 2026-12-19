import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { AskAnswerSelection } from '../../native-chat/input/questions/native-chat-ask-answer'

const option = lazyZodSchema(() =>
  z.object({ label: z.string(), description: z.string().optional() })
)
export const questionCardSchema = lazyZodSchema(() =>
  z.object({
    approval: z
      .object({
        title: z.string(),
        detail: z.string().optional(),
        description: z.string().optional(),
        decisionReason: z.string().optional(),
        options: z.array(
          z.object({
            label: z.string(),
            send: z.enum(['accept', 'decline', 'cancel']),
            declines: z.literal(true).optional()
          })
        )
      })
      .optional(),
    key: z.string(),
    questions: z
      .array(
        z.object({
          question: z.string(),
          header: z.string().optional(),
          options: z.array(option),
          multiSelect: z.boolean(),
          required: z.literal(true),
          allowOther: z.boolean()
        })
      )
      .min(1),
    submitted: z.boolean()
  })
)
export type QuestionCard = z.infer<typeof questionCardSchema>
export const questionAnswerStatus = lazyZodSchema(() =>
  z.enum(['submitted', 'stale', 'offline', 'unknown', 'invalid'])
)
export type QuestionAnswerStatus = z.infer<typeof questionAnswerStatus>
export const questionAnswerSchema = lazyZodSchema(() =>
  z.strictObject({
    decision: z.enum(['accept', 'decline', 'cancel']).optional(),
    id: z.string().uuid(),
    key: z.string().regex(/^[0-9a-f]{64}$/),
    answers: z
      .array(
        z.strictObject({
          indices: z.array(z.int().nonnegative()).max(64),
          other: z.string().max(16000).optional()
        })
      )
      .min(1)
      .max(64)
  })
)
export type QuestionAnswer = z.infer<typeof questionAnswerSchema>
export const interactionSchema = lazyZodSchema(() =>
  z.object({
    card: questionCardSchema.nullable(),
    queue: z.array(
      z.object({
        messageId: z.string(),
        editable: z.boolean().optional(),
        text: z.string(),
        turnId: z.string().optional(),
        revision: z.string().optional()
      })
    )
  })
)
export type Interaction = z.infer<typeof interactionSchema>
export type QuestionApi = {
  current: (id: string) => Promise<Interaction>
  answer: (input: QuestionAnswer) => Promise<QuestionAnswerStatus>
}
export function questionAnswer(
  id: string,
  key: string,
  selections: AskAnswerSelection[]
): QuestionAnswer {
  return { id, key, answers: selections.map(({ indices, other }) => ({ indices, other })) }
}
export function questionNotice(status: QuestionAnswerStatus | undefined, zh: boolean) {
  switch (status) {
    case 'submitted':
      return zh ? '回答已提交，等待桌面同步' : 'Answer submitted. Waiting for Desktop.'
    case 'stale':
      return zh ? '问题已变化，请核对最新问题' : 'The question changed. Check the latest request.'
    case 'offline':
      return zh ? '无法连接原生桌面，回答已保留' : 'Desktop unavailable. Your answer is retained.'
    case 'unknown':
      return zh
        ? '提交结果未知，请在原生桌面核对后再试'
        : 'Delivery uncertain. Check Desktop before retrying.'
    case 'invalid':
      return zh ? '请核对每道题的答案' : 'Check the answer for each question.'
    default:
      return undefined
  }
}
