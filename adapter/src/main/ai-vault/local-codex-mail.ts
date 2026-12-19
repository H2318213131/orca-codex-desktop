import type { DesktopBinding } from './local-codex-collaboration'
import type { LocalCodexList } from '../../shared/ai-vault/contracts/local-codex-history'
import { visibleCodexState } from '../../shared/ai-vault/contracts/local-codex-history'

// Delivery watches exist only while the native mailbox has mail parked for this grant.
const listeners = new Map<string, Set<() => void>>()
const lastIdle = new Map<string, { key: string; retried: boolean }>()
const coordinators = new Map<string, { binding: DesktopBinding; thresholds: () => unknown }>()
const enabled = new Set<string>()
export function desktopWake(session: string, value?: boolean) {
  if (value === true) {
    enabled.add(session)
  } else if (value === false) {
    enabled.delete(session)
    releaseWatch(session)
  }
  return enabled.has(session)
}
export function registerDesktopCoordinator(binding: DesktopBinding, thresholds: () => unknown) {
  coordinators.set(binding.session, { binding, thresholds })
}
export function forgetDesktopCoordinator(session: string) {
  coordinators.delete(session)
  desktopWake(session, false)
}
function releaseWatch(session: string) {
  lastIdle.delete(session)
  const pending = listeners.get(session)
  listeners.delete(session)
  if (pending) {
    for (const notify of pending) {
      notify()
    }
  }
}
export function desktopCoordinator(session: string) {
  return enabled.has(session) ? coordinators.get(session)?.binding : undefined
}
export function desktopThresholds(session: string) {
  return coordinators.get(session)?.thresholds()
}
export function watchDesktopMail(session: string, notify: () => void) {
  const current = listeners.get(session) ?? new Set<() => void>()
  current.add(notify)
  listeners.set(session, current)
  return () => {
    current.delete(notify)
    if (!current.size && listeners.get(session) === current) {
      listeners.delete(session)
      lastIdle.delete(session)
    }
  }
}
export function refreshDesktopMail(list: LocalCodexList) {
  for (const [session, pending] of listeners) {
    const binding = desktopCoordinator(session)
    const thread = binding && list.threads.find((t) => t.id === binding.thread)
    if (
      thread &&
      !thread.archived &&
      !thread.access &&
      visibleCodexState(thread.activity) === 'done'
    ) {
      const key = JSON.stringify([thread.updated, thread.activity])
      const same = lastIdle.get(session)
      if (same?.key === key && same.retried) {
        continue
      }
      lastIdle.set(session, { key, retried: same?.key === key })
      for (const notify of pending) {
        notify()
      }
    } else {
      lastIdle.delete(session)
    }
  }
}
