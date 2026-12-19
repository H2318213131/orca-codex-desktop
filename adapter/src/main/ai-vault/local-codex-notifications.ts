import { compactIdle } from './local-codex-auto'
import { updateActiveCodex } from './local-codex-active'
import { refreshDesktopMail } from './local-codex-mail'
import { createHash } from 'node:crypto'
import type { NotificationDispatchRequest } from '../../shared/notifications/notification-settings-types'
import type {
  LocalCodexList,
  LocalCodexNoticeKind
} from '../../shared/ai-vault/contracts/local-codex-history'
import { localCodexChanges } from '../../shared/ai-vault/local-codex-notices'
import { localCodexHistory } from './local-codex-reader'
import { createProjectRegistration } from './local-codex-project-registration'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type Target = { id: string; kind: LocalCodexNoticeKind; title?: string }
export function newCodexNotifications(
  previous: LocalCodexList,
  current: LocalCodexList,
  since: number,
  targets?: Map<string, Target>
): NotificationDispatchRequest[] {
  return localCodexChanges(previous, current, since).map((change) => {
    const key = createHash('sha256').update(change.key).digest('hex')
    const notificationId = `local-codex-${key}`
    targets?.set(notificationId, { id: change.id, kind: change.kind, title: change.title })
    return {
      source: 'agent-task-complete',
      surface: 'agent-session',
      agentType: 'codex',
      agentState:
        change.kind === 'permission' ? 'blocked' : change.kind === 'waiting' ? 'waiting' : 'done',
      ...(change.kind === 'failed' ? { agentTurnOutcome: 'failure' as const } : {}),
      notificationId,
      attentionKey: key,
      worktreeLabel: 'Codex'
    }
  })
}
export function watchCodexNotifications(
  dispatch: (event: NotificationDispatchRequest, target: Target) => Promise<unknown>,
  changed: () => void = () => {},
  runtime?: OrcaRuntimeService
) {
  const registerProjects = runtime && createProjectRegistration(runtime)
  let previous: LocalCodexList | undefined
  const seen = new Set<string>()
  const started = Date.now()
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  async function poll() {
    try {
      const current = await localCodexHistory().list()
      if (stopped) {
        return
      }
      updateActiveCodex(current, changed)
      void registerProjects?.(current)
      void compactIdle(current).catch(() => undefined)
      refreshDesktopMail(current)
      const targets = new Map<string, Target>()
      const events = previous
        ? newCodexNotifications(
            previous,
            current,
            Math.max(started - 5000, Date.now() - 120000),
            targets
          )
        : []
      previous = current
      for (const event of events) {
        if (stopped) {
          return
        }
        const id = event.notificationId
        const target = id && targets.get(id)
        if (!id || !target || seen.has(id)) {
          continue
        }
        seen.add(id)
        if (seen.size > 1024) {
          seen.delete(seen.values().next().value!)
        }
        await dispatch(event, target).catch(() =>
          console.warn('[notifications] Codex delivery failed')
        )
      }
    } catch {
      if (!stopped) {
        updateActiveCodex(undefined, changed)
      }
      // A disconnected Desktop can recover on the next poll.
    } finally {
      if (!stopped) {
        timer = setTimeout(() => void poll(), 2500)
      }
    }
  }
  void poll()
  return () => {
    stopped = true
    updateActiveCodex(undefined, changed)
    clearTimeout(timer)
  }
}
