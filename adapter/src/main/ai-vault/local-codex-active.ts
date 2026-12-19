import { mobileActiveWorktree } from '../runtime/rpc/workspace-client-views/mobile-active-worktree'
import { isDeepStrictEqual } from 'node:util'
import type { AgentListPublication } from '../../shared/agent-status/presentation/agent-list-status'
import {
  CODEX_ACTIVE_GROUP,
  codexActivePane,
  codexAgentTitle
} from '../../shared/ai-vault/local-codex-active'
import {
  visibleCodexState,
  type LocalCodexList,
  type LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'
import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsResult,
  RuntimeWorktreePsSummary
} from '../../shared/worktree/catalog/runtime-worktree-contracts'

// Installed phones build Home from worktree.ps. This group exists only in their snapshot.
function mobileCodexGroup(
  rows: LocalCodexThread[],
  publication?: AgentListPublication | null
): RuntimeWorktreePsSummary | undefined {
  const agents: RuntimeWorktreeAgentRow[] = []
  for (const row of rows) {
    const state = visibleCodexState(row.activity)
    const paneKey = codexActivePane(row.id)
    const verdict = publication?.verdicts[paneKey]
    const status = state === 'permission' ? 'blocked' : state
    const live = status === 'working' || status === 'waiting' || status === 'blocked'
    const at =
      (state === 'waiting' ? row.activity?.question?.at : undefined) ??
      row.activity?.at ??
      row.updated
    // Only the window knows which finishes survived a restart or were cleared.
    const activity =
      verdict?.listed &&
      ((verdict.status === status && verdict.sortAt === at) ||
        ((state === 'idle' || state === 'unconfirmed') && verdict.clearable))
        ? verdict
        : undefined
    if (!live && !activity?.clearable) {
      continue
    }
    const timestamp = activity?.sortAt ?? at
    agents.push({
      paneKey,
      parentPaneKey: null,
      state: live ? status : 'done',
      activity,
      agentType: 'codex',
      prompt: row.project,
      taskTitle: null,
      displayName: null,
      conversationName: codexAgentTitle(row),
      lastAssistantMessage: null,
      toolName: null,
      toolInput: null,
      interrupted: activity?.status === 'interrupted',
      stateStartedAt: timestamp,
      updatedAt: timestamp,
      structuredHostOwned: true
    })
  }
  if (!agents.length) {
    return
  }
  return mobileActiveWorktree(CODEX_ACTIVE_GROUP, 'Codex', agents)
}

let current: LocalCodexThread[] = []
export function updateActiveCodex(list: LocalCodexList | undefined, changed: () => void) {
  const next = list?.desktop
    ? list.threads.filter((row) => !row.archived && !row.access && row.activity)
    : []
  if (isDeepStrictEqual(current, next)) {
    return
  }
  current = next
  changed()
}
export function withActiveCodex(
  result: RuntimeWorktreePsResult,
  limit: number | undefined,
  publication?: AgentListPublication | null
): RuntimeWorktreePsResult {
  if (!current.length || result.worktrees.length >= (limit ?? 200)) {
    return result
  }
  const group = mobileCodexGroup(current, publication)
  return group
    ? { ...result, worktrees: [...result.worktrees, group], totalCount: result.totalCount + 1 }
    : result
}
