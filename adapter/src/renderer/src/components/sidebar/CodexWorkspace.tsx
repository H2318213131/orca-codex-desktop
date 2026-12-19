import { codexActiveId } from '../../../../shared/ai-vault/local-codex-active'
import { chatDraft } from '../../../../shared/ai-vault/local-codex-draft'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { FolderMinus, MessageSquarePlus } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
  Suspense,
  useLayoutEffect
} from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useCodexCatalog } from '../native-chat/local-codex-agents'
import { placeCodexThreads } from '../../../../shared/ai-vault/local-codex-placement'
import {
  getWorktreeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../../../shared/sidebar-list/hosts/folder-workspace-host-id'
import { folderWorkspaceToWorktree } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'

import { desktopCodexRow } from '../right-sidebar/ai-vault/panel/CodexAgentLine'
import type { DashboardAgentRow } from '../dashboard/rows/dashboard-agent-row'
import type {
  SidebarListModel,
  SidebarListModelArgs
} from './worktree-list/listing/sidebar-list-model'
import { useLocalCodexSelection } from '../native-chat/local-codex-selection'
const Projects = lazyWithRetry(() => import('./CodexProjects'))

export function useCodexWorkspaceRows(
  model: SidebarListModel,
  host: ExecutionHostId,
  repos: SidebarListModelArgs['repoMap'],
  groups: SidebarListModelArgs['projectGroups']
) {
  const {
    rowModel: { sectionRows: rows },
    visibleWorktrees: trees,
    visibleScope: { visibleFolderWorkspacesForRows: folders }
  } = model
  const enabled = useCodexCatalog((s) => !!s.list?.workspaceView)
  useLayoutEffect(() => {
    const catalog = useCodexCatalog.getState().list
    if (!enabled || !catalog) {
      return
    }
    const workspaces = new Map<string, { path: string; worktreeId: string }>()
    for (const row of rows) {
      if (
        row.type === 'item' &&
        getWorktreeExecutionHostId(row.worktree, row.repo, host) === 'local'
      ) {
        if (!workspaces.has(row.worktree.id)) {
          workspaces.set(row.worktree.id, { path: row.worktree.path, worktreeId: row.rowKey })
        }
      } else if (
        row.type === 'folder-workspace' &&
        getFolderWorkspaceHostId(row.folderWorkspace, row.projectGroup, host) === 'local'
      ) {
        const folder = folderWorkspaceToWorktree(row.folderWorkspace)
        workspaces.set(folder.id, {
          path: folder.path,
          worktreeId: getWorktreeHostIdentity(folder)
        })
      }
    }
    // A collapsed project has no painted rows but still owns its local checkouts.
    for (const tree of trees) {
      if (
        !workspaces.has(tree.id) &&
        getWorktreeExecutionHostId(tree, repos.get(tree.repoId), host) === 'local'
      ) {
        workspaces.set(tree.id, {
          path: tree.path,
          worktreeId: JSON.stringify(['collapsed', tree.id])
        })
      }
    }
    for (const folder of folders) {
      const group = groups.find((g) => g.id === folder.projectGroupId)
      if (group && getFolderWorkspaceHostId(folder, group, host) === 'local') {
        const tree = folderWorkspaceToWorktree(folder)
        if (!workspaces.has(tree.id)) {
          workspaces.set(tree.id, { path: tree.path, worktreeId: getWorktreeHostIdentity(tree) })
        }
      }
    }
    const workspaceRows = [...workspaces.values()]
    const placements = placeCodexThreads(catalog, workspaceRows)
    useCodexCatalog.setState({ placements, workspaceRows })
    return () => {
      if (useCodexCatalog.getState().workspaceRows === workspaceRows) {
        useCodexCatalog.setState({ placements: undefined, workspaceRows: undefined })
      }
    }
  }, [rows, host, enabled, trees, repos, folders, groups])
}

const none: DashboardAgentRow[] = []
const Attached = createContext<{
  rowKey: string
  worktreeId: string
  rows: DashboardAgentRow[]
} | null>(null)

export function CodexWorkspace({
  rowKey,
  worktreeId,
  children
}: {
  rowKey: string
  worktreeId: string
  children: ReactNode
}) {
  const bucket = useCodexCatalog((s) => s.placements?.attached.get(rowKey))
  const value = useMemo(
    () =>
      bucket
        ? {
            rowKey,
            worktreeId,
            rows: bucket.threads.map((row) => desktopCodexRow(row, undefined, worktreeId))
          }
        : null,
    [rowKey, worktreeId, bucket]
  )
  return <Attached.Provider value={value}>{children}</Attached.Provider>
}
export function useAttachedAgents(worktreeId: string) {
  const card = useContext(Attached)
  return card?.worktreeId === worktreeId ? card.rows : none
}
export function useCardAgents(worktreeId: string, agents: DashboardAgentRow[]) {
  const extra = useAttachedAgents(worktreeId)
  return useMemo(() => (extra.length ? [...agents, ...extra] : agents), [extra, agents])
}
export function useCardUnread(agents: readonly DashboardAgentRow[], unread: readonly boolean[]) {
  const selected = useLocalCodexSelection()?.unread
  return useMemo(
    () =>
      selected?.size
        ? agents.map((agent, i) => unread[i] || selected.has(codexActiveId(agent.paneKey) ?? ''))
        : unread,
    [agents, unread, selected]
  )
}
export function AttachedCodexAgents({ worktreeId }: { worktreeId: string }) {
  const card = useContext(Attached)
  const api = typeof window === 'undefined' ? undefined : window.api?.aiVault?.localCodex
  if (!card || card.worktreeId !== worktreeId || !api) {
    return null
  }
  return (
    <div
      data-workspace-agent-row=""
      data-worktree-context-menu-scope="codex"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Suspense fallback={null}>
        <Projects api={api} attachedId={card.rowKey} />
      </Suspense>
    </div>
  )
}

export function CodexProjectMenu({ worktreeId }: { worktreeId: string }) {
  const card = useContext(Attached)
  const selection = useLocalCodexSelection()
  const t = useTranslate()
  const zh = useIntlLocale().startsWith('zh')
  const project = useCodexCatalog((s) =>
    card?.worktreeId === worktreeId
      ? s.placements?.attached.get(card.rowKey)?.projects[0]
      : undefined
  )
  if (!selection || !project?.revision || !window.api?.aiVault?.localCodex?.manage) {
    return null
  }
  return (
    <>
      <DropdownMenuItem onSelect={() => selection.open(chatDraft(project, zh))}>
        <MessageSquarePlus />
        {t('components.native-chat.codexSidebar.newChat', 'New Codex chat')}
      </DropdownMenuItem>
      {!project.merged && (
        <DropdownMenuItem
          onSelect={() => useCodexCatalog.setState({ removeRequested: project.id })}
        >
          <FolderMinus />
          {t('components.native-chat.codexSidebar.removeProject', 'Remove project from Codex')}
        </DropdownMenuItem>
      )}
    </>
  )
}
