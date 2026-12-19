import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsSummary
} from '../../../../shared/worktree/catalog/runtime-worktree-contracts'

export function mobileActiveWorktree(
  id: string,
  label: string,
  agents: RuntimeWorktreeAgentRow[]
): RuntimeWorktreePsSummary {
  return {
    worktreeId: id,
    repoId: id,
    repo: label,
    path: '',
    branch: '',
    isArchived: false,
    isMainWorktree: false,
    hasHostSidebarActivity: true,
    parentWorktreeId: null,
    childWorktreeIds: [],
    displayName: label,
    workspaceStatus: '',
    sortOrder: 0,
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    linkedGitLabMR: null,
    linkedGitLabIssue: null,
    comment: '',
    isPinned: false,
    isActive: true,
    unread: false,
    liveTerminalCount: 0,
    hasAttachedPty: false,
    lastOutputAt: null,
    preview: '',
    status: agents.some((agent) => agent.state === 'waiting' || agent.state === 'blocked')
      ? 'permission'
      : agents.every((agent) => agent.state === 'done')
        ? 'done'
        : 'working',
    agents
  }
}
