import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { getAppEnvironment, hasAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { LocalCodexPage } from '../../shared/ai-vault/contracts/local-codex-history'
import {
  contextRemaining,
  MAX_REMINDER_TURNS,
  observeContextTurns,
  contextReminderCeiling,
  type ContextTurnHistory
} from '../../shared/native-chat/settings/native-chat-context-warning'
import { writeFileAtomically } from '../filesystem/atomic-file-publication'

const saved = z.object({
  turn: z.string(),
  compaction: z.string().nullable(),
  left: z.array(z.number().min(0).max(100)).max(MAX_REMINDER_TURNS + 1)
})
export function createContextWarningObserver() {
  let sequence = 0
  const seen = new Map<string, { sequence: number; history?: ContextTurnHistory }>()
  return {
    begin: () => ++sequence,
    apply: (
      id: string,
      page: LocalCodexPage,
      request: number,
      previousOfficialTurn?: unknown,
      hasUserPrompt = false
    ) => {
      const tokens = page.presentation?.tokens
      if (!tokens || !hasAppEnvironment()) {
        return
      }
      const folder = join(getAppEnvironment().getPath('userData'), 'context-reminders')
      const file = join(folder, `${id}.json`)
      let last = seen.get(id)
      if (!last) {
        let history: ContextTurnHistory | undefined
        try {
          history = saved.parse(JSON.parse(readFileSync(file, 'utf8')))
        } catch {
          /* First observation or an obsolete record. */
        }
        last = { sequence: 0, history }
      }
      if (request < last.sequence) {
        return
      }
      const history = observeContextTurns(
        last.history,
        page.messages,
        contextRemaining(Math.round((tokens.used * 100) / tokens.limit)),
        (m) => m.id.split('/')[0]!,
        typeof previousOfficialTurn === 'string' &&
          (hasUserPrompt ||
            page.messages.some(
              (m) => m.role === 'user' && m.id.startsWith(`${page.latestTurnId}/`)
            ))
          ? previousOfficialTurn
          : undefined,
        hasUserPrompt ? page.latestTurnId : undefined
      )
      if (history && history !== last.history) {
        try {
          mkdirSync(folder, { recursive: true })
          writeFileAtomically(file, JSON.stringify(history))
        } catch {
          /* Retain the live count when storage is unavailable. */
        }
      }
      last = { sequence: request, history }
      seen.delete(id)
      seen.set(id, last)
      if (seen.size > 128) {
        const first = seen.keys().next().value
        if (first) {
          seen.delete(first)
        }
      }
      const ceiling = contextReminderCeiling(last.history)
      if (last.history && last.history.left.length > 1 && page.presentation) {
        const { turn, left } = last.history
        page.presentation.contextTurnWindow = { turn, left }
        if (ceiling !== undefined) {
          page.presentation.contextReminder = { turn, ceiling }
        }
        page.revision = createHash('sha256')
          .update(JSON.stringify([page.revision, turn, left]))
          .digest('hex')
      }
    }
  }
}
