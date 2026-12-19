import { normalizeRuntimePathForComparison } from '../file-access/cross-platform-path'
import {
  visibleCodexState,
  type LocalCodexProject,
  type LocalCodexThread
} from './contracts/local-codex-history'
import { codexActivePane } from './local-codex-active'

export type Workspace = { worktreeId: string; path: string; hostId?: string }

// Display only. A matching path must never grant file access or change the execution host.
export function localWorkspaceIndex(rows: readonly Workspace[]) {
  const byPath = new Map<string, Workspace | null>()
  for (const row of rows) {
    if ((row.hostId ?? 'local') !== 'local' || !row.path) {
      continue
    }
    const path = normalizeRuntimePathForComparison(row.path)
    const previous = byPath.get(path)
    byPath.set(path, previous === undefined || previous?.worktreeId === row.worktreeId ? row : null)
  }
  return byPath
}
export function matchCodexWorkspaces(projects: LocalCodexProject[], rows: readonly Workspace[]) {
  const byPath = localWorkspaceIndex(rows)
  const result = new Map<string, string>()
  const seen = new Set<string>()
  for (const project of projects) {
    const id =
      project.root && byPath.get(normalizeRuntimePathForComparison(project.root))?.worktreeId
    if (!id) {
      continue
    }
    if (seen.has(id)) {
      result.delete(id)
    } else {
      result.set(id, project.id)
    }
    seen.add(id)
  }
  return result
}

export function codexAgentRow(row: LocalCodexThread) {
  const status = visibleCodexState(row.activity)
  const at = row.activity?.at ?? row.updated
  const working = status === 'working' || status === 'monitoring'
  const state = working
    ? 'working'
    : status === 'waiting'
      ? 'waiting'
      : status === 'blocked' || status === 'permission'
        ? 'blocked'
        : 'done'
  const outcome: 'failure' | 'cancellation' | 'success' =
    status === 'failed' ? 'failure' : status === 'interrupted' ? 'cancellation' : 'success'
  return {
    paneKey: codexActivePane(row.id),
    agentType: 'codex',
    state,
    prompt: row.title,
    updatedAt: at,
    stateStartedAt: at,
    ...(state !== 'done' ? { structuredHostOwned: true as const } : {}),
    ...(status === 'monitoring' ? { workingMode: 'monitoring' as const } : {}),
    ...(status === 'done' || status === 'failed' || status === 'interrupted'
      ? { mainAgent: { state: 'done' as const, stateStartedAt: at, outcome } }
      : {})
  } as const
}
