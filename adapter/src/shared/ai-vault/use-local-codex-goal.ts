import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { AgentSessionThreadGoalChange } from '../agent-session/thread-goals/agent-session-thread-goal-wire'
import type { LocalCodexPage } from './contracts/local-codex-history'
import { actionError, type Manage } from './contracts/local-codex-actions'

export function useLocalCodexGoal(
  id: string,
  page: LocalCodexPage | undefined,
  manage: Manage | undefined,
  setPage: Dispatch<SetStateAction<LocalCodexPage | undefined>>,
  notify: (message: string) => void,
  zh: boolean
) {
  const goal = page?.presentation?.goal
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  if (goal === undefined || !manage || page?.presentation?.modelStatus === 'restricted') {
    return null
  }
  const lifecycle = page?.activity.lifecycle
  return {
    sessionKey: id,
    goal,
    changes: 'host' as const,
    locked: pending,
    clearLocked: pending,
    agentResumes: false,
    hostClockOffsetMs: 0,
    runningTurn: lifecycle?.state === 'working' ? { startedAt: lifecycle.timestamp } : null,
    change: async (change: AgentSessionThreadGoalChange) => {
      if (sending.current) {
        return false
      }
      sending.current = true
      setPending(true)
      const result = await manage({ kind: 'goal', id, previous: goal, change }).catch(() => null)
      sending.current = false
      setPending(false)
      if (result?.status !== 'ok') {
        notify(actionError(result?.status ?? 'unknown', zh))
        return false
      }
      setPage((old) =>
        old ? { ...old, presentation: { ...old.presentation, goal: result.goal } } : old
      )
      return true
    }
  }
}
