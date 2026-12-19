import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { CompactAgentRow } from '@/components/sidebar/workspace-card/activity/worktree-card-compact-agent-row'
import { codexAgentRow } from '../../../../../../shared/ai-vault/local-codex-workspaces'
import { codexAgentTitle } from '../../../../../../shared/ai-vault/local-codex-active'
import {
  visibleCodexState,
  type LocalCodexThread
} from '../../../../../../shared/ai-vault/contracts/local-codex-history'
import { useNow } from '@/lib/window-activity/use-now'
export function CodexAgentLine({
  row,
  projectLabel,
  current,
  unread,
  select
}: {
  row: LocalCodexThread
  projectLabel?: string
  current: boolean
  unread: boolean
  select: (row: LocalCodexThread) => void
}) {
  return (
    <CompactAgentRow
      agent={desktopCodexRow(row, projectLabel)}
      now={useNow(30_000)}
      isFocusedPane={current}
      isUnvisited={unread}
      onActivate={() => select(row)}
    />
  )
}

export function desktopCodexRow(
  row: LocalCodexThread,
  projectLabel?: string,
  worktreeId?: string
): DashboardAgentRow {
  const entry = codexAgentRow(row)
  const name = codexAgentTitle(row)
  const title = projectLabel ? `${name} · ${projectLabel}` : name
  const state = visibleCodexState(row.activity)
  return {
    paneKey: entry.paneKey,
    agentType: entry.agentType,
    entry: { ...entry, prompt: name, stateHistory: [] },
    state:
      state === 'idle' || state === 'unconfirmed'
        ? 'idle'
        : state === 'unverifiable'
          ? 'unverifiable'
          : entry.state,
    startedAt: entry.stateStartedAt,
    tab: {
      id: entry.paneKey,
      worktreeId: worktreeId ?? row.group ?? 'chats',
      ptyId: null,
      title,
      customTitle: title,
      color: null,
      sortOrder: 0,
      createdAt: row.updated
    }
  }
}
