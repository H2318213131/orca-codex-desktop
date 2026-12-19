import { agentStateLabel } from '../worktree/agent-lineage/agent-row-display'
import { Folder, GitBranch, ListChecks } from 'lucide-react-native'
import { normalizeRuntimePathForComparison } from '../../../src/shared/file-access/cross-platform-path'
import { chatDraft } from '../../../src/shared/ai-vault/local-codex-draft'
import {
  localWorkspaceIndex,
  matchCodexWorkspaces
} from '../../../src/shared/ai-vault/local-codex-workspaces'
import {
  visibleCodexState,
  type LocalCodexDraftTarget,
  type LocalCodexProject,
  type LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { MobileWorkspaceSidebar } from '../session/tabs/MobileWorkspaceSidebar'
import { WorkspacePlaces, type WorkspacePlace } from '../session/tabs/MobileSessionSidebarPlaces'
import { MobileSessionOtherWorkspaces } from '../session/tabs/MobileSessionOtherWorkspaces'
import { MobileSessionSidebarTabs } from '../session/tabs/MobileSessionSidebarTabs'
import { useCachedHostWorktrees } from '../session/tabs/use-cached-host-worktrees'
import { MobileNewTabSheet } from '../session/tabs/MobileNewTabSheet'
import { useNow } from '../hooks/use-now'
import type { MobileSessionSidebar } from '../session/tabs/use-mobile-session-sidebar'
import { useMobilePrBranchContext } from '../source-control/review/pull-request/use-mobile-pr-branch-context'
import {
  panelRouteDescriptor,
  shouldShowSessionHeaderChecksAction
} from '../session/session-panel-host'
import { useRouteHandoff } from '../navigation/route-handoff'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { codexTabPresentation, CodexWorkspaceTabs } from './use-codex-workspace-tabs'
import type { FilePane } from './MobileCodexWorkspaceFiles'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'

type Props = {
  client: RpcClient
  hostId: string
  project?: LocalCodexProject
  catalog?: { projects: LocalCodexProject[]; threads: LocalCodexThread[] }
  thread: LocalCodexThread
  sidebar: MobileSessionSidebar
  tabs: CodexWorkspaceTabs
  file?: FilePane
  select: (row: LocalCodexThread) => void
  setFile: (file?: FilePane) => void
  changes: () => void
  newTab: () => void
  back: () => void
  readable: boolean
  canStart: boolean
  presentation: ReturnType<typeof codexTabPresentation>
}
export function MobileCodexWorkspaceSidebar({
  client,
  hostId,
  project,
  thread,
  catalog,
  sidebar,
  tabs,
  file,
  select,
  setFile,
  presentation,
  changes,
  newTab,
  back,
  readable,
  canStart
}: Props) {
  const t = useMobileTranslation(),
    now = useNow(60000)
  const works = useCachedHostWorktrees(hostId)
  const matching = project && matchCodexWorkspaces(catalog?.projects ?? [project], works ?? [])
  const checkout = thread.workspace
  const exact =
    checkout && !checkout.missing
      ? localWorkspaceIndex(works ?? []).get(normalizeRuntimePathForComparison(checkout.path))
      : undefined
  const workspace =
    project &&
    works?.find(
      (w) =>
        (w.hostId ?? 'local') === 'local' &&
        (checkout ? w.worktreeId === exact?.worktreeId : matching?.get(w.worktreeId) === project.id)
    )
  const worktreeId = workspace?.worktreeId ?? ''
  const { repoLoaded, isGithubRepo } = useMobilePrBranchContext({
    client: workspace ? client : null,
    connState: client.getState(),
    worktreeId,
    includeBranchIdentity: false
  })
  const router = useRouteHandoff()
  const pick = (action: () => void) => {
    if (!sidebar.docked) {
      sidebar.close()
    }
    action()
  }
  const route = (panel: 'sourceControl' | 'pr') => {
    if (workspace) {
      const target = panelRouteDescriptor(panel)
      router.push({
        pathname: target.pathname,
        params: { hostId, worktreeId, name: workspace.displayName, ...target.params }
      })
    }
  }
  const places: WorkspacePlace[] = []
  if (workspace || readable) {
    places.push({
      key: 'changes',
      icon: GitBranch,
      label: workspace
        ? t('session.header.sourceControl', 'Source control')
        : t('navigation.hostStackScreens.changes', 'Changes'),
      current: false,
      opensPage: true,
      onPress: () => pick(() => (workspace ? route('sourceControl') : changes()))
    })
  }
  if (readable) {
    places.push({
      key: 'files',
      icon: Folder,
      label: t('session.sidebar.files', 'Files'),
      opensPage: true,
      current: file?.kind === 'files',
      onPress: () => pick(() => setFile({ kind: 'files' }))
    })
  }
  if (
    workspace &&
    shouldShowSessionHeaderChecksAction({
      isFolderWorkspaceRoute: worktreeId.startsWith('folder:'),
      repoContextLoaded: repoLoaded,
      hostedChecksSupported: isGithubRepo
    })
  ) {
    places.push({
      key: 'checks',
      icon: ListChecks,
      label: t('session.headerMoreActionsSheet.checks', 'Checks'),
      opensPage: true,
      current: false,
      onPress: () => pick(() => route('pr'))
    })
  }
  const { chats, entries, activeId, choose } = presentation
  const registered = new Set(
    works
      ?.filter((w) => (w.hostId ?? 'local') === 'local')
      .map((w) => normalizeRuntimePathForComparison(w.path))
  )
  const groups = new Map<string, LocalCodexThread[]>()
  for (const row of catalog?.threads ?? []) {
    if (!row.group || row.access || row.archived) {
      continue
    }
    const group = groups.get(row.group)
    if (group) {
      group.push(row)
    } else {
      groups.set(row.group, [row])
    }
  }
  const additional = catalog?.projects.flatMap((p) => {
    if (p.id === project?.id || registered.has(normalizeRuntimePathForComparison(p.root))) {
      return []
    }
    const rows = groups.get(p.id) ?? []
    const newest = rows.toSorted((a, b) => b.updated - a.updated)
    const waiting = newest.filter((r) =>
      ['waiting', 'permission'].includes(visibleCodexState(r.activity))
    )
    const target = waiting[0] ?? newest[0]
    if (!target) {
      return []
    }
    return [
      {
        worktreeId: 'codex-project:' + p.id,
        name: p.name,
        needsYou: waiting.length,
        stateWord: waiting.length ? agentStateLabel(visibleCodexState(target.activity), t) : '',
        ask: '',
        paneKey: null,
        activityAt: newest[0]?.updated ?? null,
        open: () => select(target)
      }
    ]
  })
  const name = project?.name ?? thread.project
  return (
    <MobileWorkspaceSidebar
      name={workspace?.displayName || checkout?.label || name || 'Codex'}
      place={
        workspace
          ? [workspace.repo, workspace.branch].filter(Boolean).join('/')
          : checkout?.path || project?.root || 'Codex'
      }
      sidebar={sidebar}
      createDisabled={!canStart}
      onNewTab={newTab}
    >
      {(reveal) => (
        <>
          <WorkspacePlaces places={places} />
          <MobileSessionSidebarTabs
            tabs={entries}
            now={now}
            activeSessionTabId={activeId}
            frozen={!sidebar.docked}
            onCurrentLayout={reveal}
            onPick={(tab) => pick(() => choose(tab))}
            handleCloseSessionTab={async (tab) => {
              if (tab.type === 'file') {
                tabs.closeFile(tab.relativePath)
                if (file?.kind === 'preview' && file.path === tab.relativePath) {
                  const next = tabs.files.find((p) => p !== tab.relativePath)
                  if (next) {
                    setFile({ kind: 'preview', path: next, line: 1 })
                  } else if (chats.length) {
                    setFile(undefined)
                  } else {
                    back()
                  }
                }
              } else {
                tabs.closeChat(tab.id)
                if (tab.id === thread.id) {
                  const other = chats.find((r) => r.id !== tab.id)
                  if (other) {
                    select(other)
                  } else if (readable && tabs.files.length) {
                    setFile(
                      file?.kind === 'preview'
                        ? file
                        : { kind: 'preview', path: tabs.files[0]!, line: 1 }
                    )
                  } else {
                    back()
                  }
                }
              }
              return true
            }}
          />
          <MobileSessionOtherWorkspaces
            extra={additional}
            hostId={hostId}
            worktreeId={worktreeId}
            now={now}
            sidebar={sidebar}
          />
        </>
      )}
    </MobileWorkspaceSidebar>
  )
}
export function MobileCodexTabSheets({
  menu,
  close,
  project,
  select,
  siblings,
  canStart
}: {
  menu: 'new' | 'history' | undefined
  close: () => void
  project?: LocalCodexDraftTarget
  select: (r: LocalCodexThread) => void
  siblings: LocalCodexThread[]
  canStart: boolean
}) {
  const t = useMobileTranslation(),
    zh = useMobileUiLocale().startsWith('zh')
  return (
    <>
      <MobileNewTabSheet
        visible={menu === 'new'}
        workspaceName={
          project === 'chats' ? (zh ? 'Codex 聊天' : 'Codex chats') : (project?.name ?? 'Codex')
        }
        onClose={close}
        agentOptions={canStart ? [{ agent: 'codex', label: 'Codex', nativeChatDefault: true }] : []}
        agentStatusRow={null}
        surfaceChoice={null}
        bot={null}
        terminalShells={[]}
        canCreateBrowser={false}
        browserProfileLabel={null}
        canCreateMarkdownNote={false}
        onCreateAgent={() => {
          if (canStart && project) {
            select(chatDraft(project, zh))
          }
        }}
      />
      <ActionSheetModal
        visible={menu === 'history'}
        title={t('session.headerMoreActionsSheet.agentHistory', 'Agent history')}
        onClose={close}
        actions={siblings
          .filter((r) => !r.access)
          .map((row) => ({ id: row.id, label: row.title || row.id, onPress: () => select(row) }))}
      />
    </>
  )
}
