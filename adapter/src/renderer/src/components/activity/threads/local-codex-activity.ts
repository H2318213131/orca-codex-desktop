import type { DashboardCard } from '../../../../../shared/agent-status/presentation/dashboard-snapshot'
import type { AgentStatusEntry } from '../../../../../shared/agent-status/contracts/agent-status-types'
import { standaloneActivityWorktree } from '../events/activity-standalone-worktree'
import { buildAgentPaneThreads } from './activity-thread-builder'
import type { ActivityEvent, ActivityLiveAgentSnapshot } from './activity-thread-types'

// Display-only owners keep Desktop sessions out of the terminal store and paired-client feed.
export function codexActivityThreads(
  cards: DashboardCard[],
  cleared: Record<string, number>,
  liveOnly: boolean
) {
  const events: ActivityEvent[] = []
  const liveAgentByPaneKey: Record<string, ActivityLiveAgentSnapshot> = {}
  for (const card of cards) {
    const { paneKey, dotState: state, stateChangedAt: timestamp } = card
    if (
      state === 'idle' ||
      (state === 'done' && (liveOnly || timestamp <= (cleared[paneKey] ?? 0)))
    ) {
      continue
    }
    const worktree = {
      ...standaloneActivityWorktree(card.worktreeId, 'local'),
      repoId: card.repoId,
      displayName: card.worktreeName,
      branch: card.worktreeName
    }
    const tab = {
      id: card.tabId,
      worktreeId: worktree.id,
      ptyId: null,
      title: card.conversationName ?? card.worktreeName,
      customTitle: card.conversationName ?? null,
      color: null,
      sortOrder: 0,
      createdAt: card.startedAt
    }
    const entry: AgentStatusEntry = {
      paneKey,
      agentType: 'codex',
      state,
      prompt: '',
      stateHistory: [],
      stateStartedAt: timestamp,
      updatedAt: timestamp,
      ...(state === 'done'
        ? {
            mainAgent: {
              state,
              stateStartedAt: timestamp,
              outcome:
                card.verdict === 'failed'
                  ? 'failure'
                  : card.verdict === 'interrupted'
                    ? 'cancellation'
                    : 'success'
            }
          }
        : {})
    }
    const base = { entry, worktree, repo: null, tab, agentType: card.agentType, timestamp }
    if (state !== 'done') {
      liveAgentByPaneKey[paneKey] = { ...base, state }
    }
    if (!liveOnly) {
      events.push({
        ...base,
        id: `${paneKey}:${state}:${timestamp}`,
        state,
        observedAt: timestamp,
        unread: card.unseen,
        agentAlive: state !== 'done'
      })
    }
  }
  return buildAgentPaneThreads({ events, liveAgentByPaneKey })
}
