import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { AGENT_JOURNAL_THREAD_GOAL_STATUSES } from '../../agent-session/journal/agent-session-journal-types'
import { AGENT_SESSION_THREAD_GOAL_OBJECTIVE_MAX_LENGTH } from '../../agent-session/thread-goals/agent-session-thread-goal-wire'
const objective = lazyZodSchema(() =>
  z.string().trim().min(1).max(AGENT_SESSION_THREAD_GOAL_OBJECTIVE_MAX_LENGTH)
)
export const threadGoal = lazyZodSchema(() =>
  z.object({
    objective,
    status: z.enum(AGENT_JOURNAL_THREAD_GOAL_STATUSES),
    tokenBudget: z.number().nullable(),
    tokensUsed: z.number(),
    timeUsedSeconds: z.number(),
    createdAt: z.number(),
    updatedAt: z.number()
  })
)
const goalChange = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('set'), objective }),
    z.strictObject({ kind: z.literal('status'), status: z.enum(['active', 'paused']) }),
    z.strictObject({ kind: z.literal('clear') })
  ])
)
const count = lazyZodSchema(() => z.int().nonnegative().optional())
export const breakdown = lazyZodSchema(() =>
  z.object({
    inputTokens: count,
    cachedInputTokens: count,
    cacheWriteInputTokens: count,
    outputTokens: count,
    reasoningOutputTokens: count,
    totalTokens: count
  })
)
export const usage = lazyZodSchema(() =>
  z.object({ last: breakdown.optional(), total: breakdown.optional() })
)
export const task = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    kind: z.enum(['agent', 'command']),
    name: z.string(),
    status: z.string()
  })
)
export const details = lazyZodSchema(() =>
  z.object({ usage: usage.optional(), tasks: z.array(task).optional() })
)
export type Details = z.infer<typeof details>
const id = lazyZodSchema(() => z.uuid())
const stream = lazyZodSchema(() =>
  z.object({
    turnId: id,
    itemId: z.string().min(1).max(256),
    at: z.int().nonnegative(),
    text: z.string().max(32768),
    command: z.string().max(2048).optional()
  })
)
export type CodexStream = z.infer<typeof stream>
const path = lazyZodSchema(() => z.string().max(2048))
export const detailActions = () =>
  [
    z.strictObject({
      kind: z.literal('goal'),
      id,
      previous: threadGoal.nullable(),
      change: goalChange
    }),
    z.strictObject({ kind: z.literal('watch'), id, version: z.string().max(96).optional() }),
    z.strictObject({
      kind: z.literal('files'),
      id,
      path,
      query: z.string().trim().max(96).optional()
    }),
    z.strictObject({
      kind: z.literal('preview'),
      id,
      path,
      offset: z.int().nonnegative().max(12000000).optional(),
      version: z.string().length(64).optional()
    }),
    z.strictObject({ kind: z.literal('forkOptions'), id }),
    z.strictObject({ kind: z.literal('sideChats'), id }),
    z.strictObject({
      kind: z.literal('sideChat'),
      id,
      question: z
        .string()
        .trim()
        .max(128 * 1024)
    }),
    z.strictObject({
      kind: z.literal('fork'),
      id,
      turnId: z.uuid(),
      latest: z.boolean(),
      newWorktree: z.literal(true).optional()
    }),
    z.strictObject({ kind: z.literal('worker'), id, childId: z.uuid().optional() })
  ] as const
export const detailResult = () => ({
  sideChats: z
    .array(z.object({ id: z.uuid(), title: z.string(), pinned: z.boolean().optional() }))
    .optional(),
  persistent: z.boolean().optional(),
  canCreateWorktree: z.boolean().optional(),
  sideDelivery: z.enum(['sent', 'failed', 'unconfirmed']).optional(),
  imageMime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']).optional(),
  nextOffset: z.int().positive().optional(),
  goal: threadGoal.nullable().optional(),
  streams: z.array(stream).max(8).optional(),
  incremental: z.boolean().optional(),
  tasks: z.array(task).optional(),
  version: z.string().optional(),
  files: z.array(z.object({ path, name: z.string(), folder: z.boolean() })).optional(),
  more: z.boolean().optional(),
  path: path.optional(),
  lines: z.array(z.string()).optional()
})
