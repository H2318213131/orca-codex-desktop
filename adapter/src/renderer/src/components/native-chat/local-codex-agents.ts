import { create } from 'zustand'
import {
  placeCodexThreads,
  type CodexPlacement
} from '../../../../shared/ai-vault/local-codex-placement'
import { shallow } from 'zustand/shallow'
import {
  codexActiveId,
  codexActivePane,
  codexAgentTitle
} from '../../../../shared/ai-vault/local-codex-active'
import {
  visibleCodexState,
  type LocalCodexList,
  type LocalCodexThread
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import {
  DASHBOARD_MAX_LABEL_LENGTH,
  dashboardCardBaseDisplayState,
  type DashboardCard,
  type DashboardSnapshot
} from '../../../../shared/agent-status/presentation/dashboard-snapshot'
import { dashboardBucketForDotState } from '../dashboard/snapshot/dashboard-card-bucket'

type Outcome = { updated: number; at: number; state: 'done' | 'failed' | 'interrupted' }
const historyKey = 'orca.localCodex.finishedTurns'

function loadOutcomes(): Map<string, Outcome> {
  const results = new Map<string, Outcome>()
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    if (Array.isArray(saved)) {
      for (const item of saved.slice(-512)) {
        if (!Array.isArray(item)) {
          continue
        }
        const [id, updated, at, state] = item
        if (
          typeof id === 'string' &&
          Number.isFinite(updated) &&
          Number.isFinite(at) &&
          (state === 'done' || state === 'failed' || state === 'interrupted')
        ) {
          results.set(id, { updated, at, state })
        }
      }
    }
  } catch {
    // Temporary profiles may not have storage.
  }
  return results
}

// Desktop only includes recent turn results on cold start. Never store titles or message text.
export function projectCodexAgents(
  list: LocalCodexList,
  unread: ReadonlySet<string>
): DashboardCard[] {
  if (!list.desktop) {
    return []
  }
  const outcomes = loadOutcomes()
  let changed = false
  const cards: DashboardCard[] = []
  for (const row of list.threads) {
    if (row.access || row.archived || !row.activity) {
      continue
    }
    const saved = outcomes.get(row.id)
    let state = visibleCodexState(row.activity)
    let at =
      (state === 'waiting' ? row.activity.question?.at : undefined) ??
      row.activity.at ??
      row.updated
    if ((state === 'idle' || state === 'unconfirmed') && saved?.updated === row.updated) {
      state = saved.state
      at = saved.at
    }
    if (state === 'done' || state === 'failed' || state === 'interrupted') {
      if (saved?.updated !== row.updated || saved.at !== at || saved.state !== state) {
        outcomes.set(row.id, { updated: row.updated, state, at })
        changed = true
      }
    } else if (saved) {
      outcomes.delete(row.id)
      changed = true
    }
    if (
      state === 'idle' ||
      state === 'unconfirmed' ||
      state === 'unverifiable' ||
      state === 'monitoring'
    ) {
      continue
    }
    const dotState =
      state === 'permission'
        ? 'blocked'
        : state === 'failed' || state === 'interrupted'
          ? 'done'
          : state
    const unseen = unread.has(row.id) && state !== 'working' && state !== 'interrupted'
    const paneKey = codexActivePane(row.id)
    const project = (row.project || 'Codex').slice(0, DASHBOARD_MAX_LABEL_LENGTH)
    const title = (codexAgentTitle(row) || project).slice(0, DASHBOARD_MAX_LABEL_LENGTH)
    const repoId = codexActivePane(row.group ?? 'other')
    cards.push({
      paneKey,
      tabId: paneKey,
      leafId: null,
      ptyId: null,
      agentType: 'codex',
      executionHostId: 'local',
      hostKind: 'local',
      workspaceKind: 'folder',
      repoId,
      worktreeId: repoId,
      repoName: project,
      worktreeName: project,
      conversationName: title,
      task: '',
      dotState,
      unseen,
      verdict: state === 'failed' || state === 'interrupted' ? state : undefined,
      bucket: dashboardBucketForDotState(dashboardCardBaseDisplayState({ dotState, unseen })),
      startedAt: at,
      stateChangedAt: at,
      finishedAt: dotState === 'done' ? at : null
    })
  }
  if (changed) {
    try {
      const recent = [...outcomes].sort((a, b) => b[1].at - a[1].at).slice(0, 512)
      localStorage.setItem(
        historyKey,
        JSON.stringify(recent.map(([id, o]) => [id, o.updated, o.at, o.state]))
      )
    } catch {
      // The live catalog still works without persistence.
    }
  }
  return cards
}

type Catalog = {
  removeRequested?: string
  placements?: CodexPlacement
  workspaceRows?: Parameters<typeof placeCodexThreads>[1]
  list?: LocalCodexList
  failed: boolean
  readAt?: Date
  cards: DashboardCard[]
  open?: (row: LocalCodexThread) => void
  mark?: (ids: string[], unread: boolean) => void
  refresh?: () => void
}
export const useCodexCatalog = create<Catalog>(() => ({ failed: false, cards: [] }))

export function publishCodexCards(
  list: LocalCodexList | undefined,
  unread: ReadonlySet<string>,
  readAt?: Date
) {
  const cards = list ? projectCodexAgents(list, unread) : []
  const { cards: previous, workspaceRows } = useCodexCatalog.getState()
  const changed =
    cards.length !== previous.length || cards.some((card, i) => !shallow(card, previous[i]))
  if (changed || readAt) {
    useCodexCatalog.setState({
      cards: changed ? cards : previous,
      ...(readAt
        ? {
            list,
            failed: !list,
            readAt,
            placements:
              list?.workspaceView && workspaceRows
                ? placeCodexThreads(list, workspaceRows)
                : undefined
          }
        : {})
    })
  }
}

export function markCodexCards(ids: string[], unseen: boolean) {
  const keys = new Set(ids.map(codexActivePane))
  const { cards } = useCodexCatalog.getState()
  const updated = cards.map((card) => {
    if (
      !keys.has(card.paneKey) ||
      card.unseen === unseen ||
      card.dotState === 'working' ||
      card.verdict === 'interrupted'
    ) {
      return card
    }
    return {
      ...card,
      unseen,
      bucket: dashboardBucketForDotState(dashboardCardBaseDisplayState({ ...card, unseen }))
    }
  })
  if (updated.some((card, i) => card !== cards[i])) {
    useCodexCatalog.setState({ cards: updated })
  }
}

export function revealCodexAgent(key: string) {
  const id = codexActiveId(key)
  if (!id) {
    return false
  }
  const { list, open } = useCodexCatalog.getState()
  const row = list?.desktop && list.threads.find((r) => r.id === id && !r.archived && !r.access)
  if (row) {
    open?.(row)
  }
  return true
}

export function withCodexCards(
  snapshot: DashboardSnapshot,
  cards: DashboardCard[]
): DashboardSnapshot {
  if (!cards.length) {
    return snapshot
  }
  const projects = new Map(cards.map((c) => [c.repoId, c.repoName]))
  const filters = snapshot.filterOptions
  return {
    ...snapshot,
    cards: [...snapshot.cards, ...cards],
    filterOptions: filters && {
      ...filters,
      projects: [...filters.projects, ...Array.from(projects, ([id, label]) => ({ id, label }))]
    }
  }
}
