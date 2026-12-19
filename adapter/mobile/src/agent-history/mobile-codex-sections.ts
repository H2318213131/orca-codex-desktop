import { visibleCodexState } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  applyAgentPaneActivityFlags,
  createAgentPaneActivityFlags,
  rankWorktreeStatus,
  type WorktreeStatus
} from '../../../src/shared/worktree/row-display/worktree-status-rollup'
import { codexAgentRow } from '../../../src/shared/ai-vault/local-codex-workspaces'
import type { LocalCodexThread } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import type { ReactNode } from 'react'
import { resolveWorktreeHostId } from '../worktree/row-presentation/worktree-host-context-labels'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'
import type { CodexPlacement } from '../../../src/shared/ai-vault/local-codex-placement'
type Hosts = Parameters<typeof resolveWorktreeHostId>[1]
import type { Section } from '../worktree/workspace-list/workspace-list-types'
import {
  groupLocalCodexThreads,
  type LocalCodexList
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { placeCodexThreads } from '../../../src/shared/ai-vault/local-codex-placement'
export function codexSections(
  list: LocalCodexList,
  filter: string,
  zh: boolean,
  recentFrom?: LocalCodexList
) {
  const names = new Map(list.projects.map((p) => [p.id, p.name]))
  names.set('pinned', zh ? 'Codex 置顶' : 'Pinned in Codex')
  names.set('recent', zh ? '最近' : 'Recent')
  names.set('chats', zh ? 'Codex 聊天' : 'Codex chats')
  names.set('other', zh ? '其他 Codex 会话' : 'Other Codex chats')
  const matches = list.threads.filter((row) =>
    ['Codex', row.title, row.project, names.get(row.group ?? '')]
      .join(' ')
      .toLowerCase()
      .includes(filter)
  )
  const groups = groupLocalCodexThreads(
    list,
    matches.filter((row) => !row.archived),
    true,
    filter ? undefined : recentFrom
  )
  groups.set(
    'archived',
    matches.filter((row) => row.archived)
  )
  names.set('archived', zh ? 'Orca 归档' : 'Archived in Orca')
  return Array.from(groups, ([id, items]) => ({ id, title: names.get(id) ?? id, items })).filter(
    (group) =>
      group.id === 'recent' ||
      group.items.length ||
      (!filter && list.projects.some((p) => p.id === group.id))
  )
}
export function mobileCodexPlacements(
  list: LocalCodexList,
  filter: string,
  workspaces: readonly Section[],
  catalog?: readonly Worktree[],
  hosts?: Hosts
) {
  const candidates = new Map<string, { path: string; worktreeId: string }>()
  if (list.workspaceView && !filter) {
    for (const section of workspaces) {
      for (const { row, view } of section.data) {
        if (
          (hosts && resolveWorktreeHostId(row, hosts) !== 'local') ||
          row.botHome ||
          view.botWorkspace ||
          view.botFacts ||
          view.botGroupFacts ||
          view.botChat ||
          view.hostContextHealthLabel ||
          (view.hostContextHostId ?? 'local') !== 'local' ||
          (row.hostId ?? 'local') !== 'local'
        ) {
          continue
        }
        if (!candidates.has(row.worktreeId)) {
          candidates.set(row.worktreeId, {
            path: row.path,
            worktreeId: JSON.stringify([section.key, row.worktreeId])
          })
        }
      }
    }
    if (hosts) {
      for (const row of catalog ?? []) {
        if (
          row.botHome ||
          !row.path ||
          resolveWorktreeHostId(row, hosts) !== 'local' ||
          candidates.has(row.worktreeId)
        ) {
          continue
        }
        candidates.set(row.worktreeId, {
          path: row.path,
          worktreeId: JSON.stringify(['collapsed', row.worktreeId, null])
        })
      }
    }
  }
  // Phone lists keep unpinned side chats in the parent's side chat picker.
  const threads = list.threads.filter((row) => !row.sideParent || row.pinned)
  return placeCodexThreads({ ...list, threads }, [...candidates.values()])
}

export function attachedBucket(
  placement: CodexPlacement | undefined,
  row: Worktree,
  key: string,
  hosts?: Hosts
) {
  if (
    (row.hostId ?? 'local') !== 'local' ||
    (hosts && resolveWorktreeHostId(row, hosts) !== 'local')
  ) {
    return
  }
  const bucket = placement?.attached.get(JSON.stringify([key, row.worktreeId]))
  return bucket?.hostPath === row.path ? bucket : undefined
}
export function attachedProject(
  placement: CodexPlacement | undefined,
  row: Worktree,
  sections: readonly Section[],
  hosts?: Hosts
) {
  for (const section of sections) {
    const project = attachedBucket(placement, row, section.key, hosts)?.projects[0]
    if (project?.revision) {
      return project.id
    }
  }
}
export function mobileCodexRow(row: LocalCodexThread, projectLabel?: string) {
  return {
    ...codexAgentRow(row),
    parentPaneKey: null,
    taskTitle: null,
    displayName: null,
    conversationName: projectLabel ? `${row.title} · ${projectLabel}` : row.title,
    lastAssistantMessage: null,
    toolName: null,
    toolInput: null,
    interrupted: row.activity?.state === 'interrupted'
  }
}

export function cardAgents(
  bucket: ReturnType<typeof attachedBucket>,
  unread: ReadonlySet<string>,
  render: (bucket: NonNullable<ReturnType<typeof attachedBucket>>) => ReactNode
) {
  if (!bucket?.threads.length) {
    return null
  }
  const flags = createAgentPaneActivityFlags()
  const states = new Map<string, ReturnType<typeof visibleCodexState>>()
  const agents = bucket.threads.map((row) => {
    const agent = mobileCodexRow(row)
    const state = visibleCodexState(row.activity)
    states.set(agent.paneKey, state)
    if (!row.access && state !== 'idle' && state !== 'unconfirmed' && state !== 'unverifiable') {
      applyAgentPaneActivityFlags(flags, agent)
    }
    return agent
  })
  return {
    agents,
    states,
    unread: bucket.threads.some((row) => unread.has(row.id)),
    render: () => render(bucket),
    status: (status: WorktreeStatus | null) => {
      const combined = rankWorktreeStatus(status ?? 'inactive', {
        ...flags,
        hasFailed: flags.hasFailed || status === 'failed',
        hasInterrupted: flags.hasInterrupted || status === 'interrupted',
        hasUnconfirmed: flags.hasUnconfirmed || status === 'unconfirmed'
      })
      return combined === 'inactive' ? status : combined
    }
  }
}
