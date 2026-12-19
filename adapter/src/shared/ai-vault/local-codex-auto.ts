import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const compactRule = lazyZodSchema(() =>
  z
    .strictObject({
      enabled: z.boolean(),
      unit: z.enum(['percent', 'tokens']),
      threshold: z.int().positive(),
      seconds: z.int().positive().max(2147483647)
    })
    .refine((r) => r.unit !== 'percent' || r.threshold <= 100)
)
export type CompactRule = z.infer<typeof compactRule>
export const defaultRule: CompactRule = {
  enabled: false,
  unit: 'percent',
  threshold: 80,
  seconds: 300
}
export const compactPreferences = lazyZodSchema(() =>
  z.object({
    global: compactRule,
    override: compactRule.nullable()
  })
)
