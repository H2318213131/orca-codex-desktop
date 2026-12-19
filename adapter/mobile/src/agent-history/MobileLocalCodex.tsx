import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { MobileCodexOrder } from './MobileCodexOrder'
import type { DragReorderMove } from '../components/reorder/drag-reorder-positions'
import { AddMobileCodexProject } from './AddMobileCodexProject'
import { chatDraft } from '../../../src/shared/ai-vault/local-codex-draft'
import type { Section, Worktree } from '../worktree/workspace-list/workspace-list-types'
import {
  cardAgents,
  attachedBucket,
  attachedProject,
  codexSections,
  mobileCodexPlacements
} from './mobile-codex-sections'
import { localCodexChanges, noticeLabel } from '../../../src/shared/ai-vault/local-codex-notices'
import type { useTransientToast } from '../components/feedback/TransientToast'
import { MobileCodexToolbar } from './MobileCodexToolbar'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { useHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import {
  LOCAL_CODEX_MOBILE_SEND,
  type LocalCodexProject,
  type LocalCodexList,
  type LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { actionError } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator } from 'react-native'
import { Plus, FolderMinus } from 'lucide-react-native'
import { observeHistory } from '../../../src/shared/ai-vault/local-codex-observer'
import { MobileCodexGroup } from './MobileCodexGroup'
import { MobileCodexRecentSheet } from './MobileCodexRecentSheet'
import type { WrapReorderTarget } from '../components/reorder/DragReorderRow'
import { ListRow } from '../components/list/ListGroup'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { readCatalog, manageDesktop } from './mobile-local-codex'
import { PROJECTLESS_DRAFT_ID } from './workspace-codex-launch'

export function useMobileLocalCodex(
  client: RpcClient | null,
  search: string,
  selected: string | undefined,
  select: (row: LocalCodexThread) => void,
  notify: ReturnType<typeof useTransientToast>['showActionToast'],
  workspaces: readonly Section[] = [],
  hostRows?: readonly Worktree[],
  hosts?: Parameters<typeof mobileCodexPlacements>[4]
) {
  const locale = useMobileUiLocale()
  const t = useMobileTranslation()
  const zh = locale.startsWith('zh')
  const canManage = useHostProtocolGates().hostCapabilities.includes(LOCAL_CODEX_MOBILE_SEND)
  const moving = useRef(false)
  const [orderVersion, resetOrder] = useState(0)
  function move(kind: 'project' | 'thread', change: DragReorderMove) {
    if (!client || !canManage || moving.current) {
      return false
    }
    moving.current = true
    const target = 'beforeId' in change ? change.beforeId : change.afterId
    void manageDesktop(client, { kind, id: change.movedId, target, after: 'afterId' in change })
      .then(async (result) => {
        if (result.status !== 'ok') {
          throw new Error(actionError(result.status, zh))
        }
        const next = await readCatalog(client)
        setList(next)
      })
      .catch(() => {
        resetOrder((n) => n + 1)
        notify(zh ? '未能保存排序，请重试' : 'Could not save order. Try again.', {
          label: zh ? '重试' : 'Retry',
          onPress: () => move(kind, change)
        })
      })
      .finally(() => {
        moving.current = false
      })
    return true
  }
  const [menuId, setMenuId] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<LocalCodexProject>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const removeLabel = zh ? '移除项目' : 'Remove project'
  async function remove() {
    if (!client || !removing?.revision || busy) {
      return
    }
    setBusy(true)
    const result = await manageDesktop(client, {
      kind: 'removeProject',
      id: removing.id,
      revision: removing.revision
    }).catch(() => ({ status: 'unknown' as const }))
    setBusy(false)
    if (result.status === 'ok') {
      setRemoving(undefined)
    } else {
      setError(actionError(result.status, zh))
    }
  }
  const [catalog, setList] = useState<LocalCodexList>()
  const [temporaryView, setTemporaryView] = useState<RpcClient | null>(null)
  const [switching, setSwitching] = useState(false)
  // Hosts predating shared layouts omit the field and reject the new action.
  const legacy = catalog?.workspaceView === undefined
  const list =
    legacy && catalog && client && temporaryView === client
      ? { ...catalog, workspaceView: true }
      : catalog
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['pinned', 'recent']))
  const [unread, setUnread] = useState<Set<string>>(() => new Set())
  const seen = useRef(new Set<string>())
  const previous = useRef<LocalCodexList | undefined>(undefined)
  useEffect(() => {
    if (!selected) {
      return
    }
    setUnread((old) => {
      const next = new Set(old)
      next.delete(selected)
      return next
    })
  }, [selected])
  useEffect(() => {
    if (!client) {
      previous.current = undefined
      setList(undefined)
      return
    }
    return observeHistory(2500, async (current) => {
      try {
        const value = await readCatalog(client)
        if (!current()) {
          return
        }
        const before = previous.current
        previous.current = value
        if (before) {
          for (const change of localCodexChanges(before, value, Date.now() - 120000)) {
            const { id, key, kind } = change
            if (seen.current.has(key)) {
              continue
            }
            seen.current.add(key)
            if (seen.current.size > 1024) {
              seen.current.delete(seen.current.values().next().value!)
            }
            if (id !== selected) {
              setUnread((old) => new Set([...old, id]))
            }
            const policy = value.noticePolicy
            const question = kind === 'waiting' || kind === 'permission'
            if (
              !policy ||
              !(question
                ? policy.waiting
                : policy.done && (!policy.suppressWhenFocused || id !== selected))
            ) {
              continue
            }
            const label = noticeLabel(kind, zh)
            notify(change.title ? `${label} · ${change.title}` : label, {
              label: zh ? '查看' : 'Open',
              onPress: () => {
                const row = previous.current?.threads.find((r) => r.id === id && !r.access)
                if (row) {
                  select(row)
                }
              }
            })
          }
        }
        setList(value)
        setFailed(false)
      } catch {
        if (current()) {
          setList(undefined)
          setFailed(true)
        }
      }
    })
  }, [client, selected, select, notify, zh])
  const filter = search.trim().toLowerCase()
  const placement = useMemo(
    () => (list ? mobileCodexPlacements(list, filter, workspaces, hostRows, hosts) : undefined),
    [list, filter, workspaces, hostRows, hosts]
  )
  const sections = useMemo(
    () => (placement ? codexSections(placement.separate, filter, zh, placement.source) : []),
    [placement, filter, zh]
  )
  if (!client) {
    return null
  }
  if (failed) {
    return {
      failed: true,
      count: 0,
      element: <ListRow title={t('codexHost.retrying', 'Cannot load Codex. Retrying…')} />
    }
  }
  if (!list) {
    return { count: 0, element: <ActivityIndicator /> }
  }
  const menu = canManage ? list.projects.find((p) => p.id === menuId && p.revision) : undefined
  const draft =
    canManage && selected?.startsWith('draft:')
      ? selected === PROJECTLESS_DRAFT_ID
        ? 'chats'
        : list.projects.find((p) => p.root && p.revision && `draft:${p.id}` === selected)
      : undefined
  const current = draft ? chatDraft(draft, zh) : list.threads.find((r) => r.id === selected)
  const native = !!list.workspaceView
  const toggleView = async () => {
    if (legacy) {
      setTemporaryView(native ? null : client)
      notify(t('codexHost.temporary', 'This page only. Restart desktop Orca to sync.'))
      return
    }
    setSwitching(true)
    try {
      const result = await manageDesktop(client, { kind: 'workspaceView', enabled: !native })
      if (result.status !== 'ok') {
        throw new Error('Cannot change Codex view')
      }
      setList((current) => current && { ...current, workspaceView: !native })
    } catch {
      notify(t('codexHost.failed', 'Could not change view'), {
        label: zh ? '重试' : 'Retry',
        onPress: () => void toggleView()
      })
    } finally {
      setSwitching(false)
    }
  }
  const renderSection = (
    { id, title, items }: (typeof sections)[number],
    wrapProject: WrapReorderTarget,
    sortable = false,
    bucket?: LocalCodexList & { hostPath?: string }
  ) => {
    return (
      <MobileCodexGroup
        key={id}
        section={{ id, title, items }}
        {...{
          wrapProject,
          sortable,
          hostPath: bucket?.hostPath,
          list: bucket ?? list,
          canManage,
          expanded,
          filter,
          unread,
          client,
          select,
          move,
          setExpanded,
          setMenuId
        }}
      />
    )
  }
  return {
    projectMenu: (row: Worktree) => {
      const id = canManage && attachedProject(placement, row, workspaces, hosts)
      return id ? () => setMenuId(id) : undefined
    },
    workspace: (row: Worktree, sectionKey: string) => {
      const bucket = attachedBucket(placement, row, sectionKey, hosts)
      return cardAgents(bucket, unread, (group) => (
        <GestureHandlerRootView key={orderVersion}>
          {codexSections(group, '', zh).map((section) =>
            renderSection(section, (content) => content, false, group)
          )}
        </GestureHandlerRootView>
      ))
    },
    projects: list.projects,
    threads: list.threads,
    restartRequired: legacy && draft === 'chats',
    current: current?.access || (legacy && draft === 'chats') ? undefined : current,
    siblings: list.threads
      .filter((row) => current && row.group === current.group && row.archived === current.archived)
      .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity)),
    count: sections.length,
    sheet:
      canManage && adding ? (
        <AddMobileCodexProject
          client={client}
          zh={zh}
          onClose={() => setAdding(false)}
          added={(id) => setExpanded((old) => new Set([...old, id]))}
        />
      ) : null,
    element: (
      <>
        {canManage && menuId === 'recent' && (
          <MobileCodexRecentSheet
            client={client}
            range={list.recentRange}
            close={() => setMenuId(undefined)}
            saved={(range) => setList((old) => old && { ...old, recentRange: range })}
            notify={notify}
          />
        )}
        <ActionSheetModal
          visible={!!menu}
          title={menu?.name}
          groupDestructive
          actions={
            menu
              ? [
                  ...(menu.root
                    ? [
                        {
                          label: zh ? '新建会话' : 'New chat',
                          icon: Plus,
                          closeBeforePress: true,
                          onPress: () => {
                            setExpanded((old) => new Set([...old, menu.id]))
                            select(chatDraft(menu, zh))
                          }
                        }
                      ]
                    : []),
                  {
                    label: removeLabel,
                    icon: FolderMinus,
                    disabled: menu.merged,
                    destructive: true,
                    closeBeforePress: true,
                    onPress: () => {
                      setError('')
                      setRemoving(menu)
                    }
                  }
                ]
              : []
          }
          onClose={() => setMenuId(undefined)}
        />
        <ActionSheetModal
          visible={!!removing}
          title={removeLabel + ' · ' + (removing?.name ?? '')}
          message={[
            removing?.root,
            zh
              ? '将从官方 Codex Desktop 和 Orca 移除。已有会话移至无项目聊天，磁盘文件保留。'
              : 'Remove from Desktop and Orca. Chats become projectless and files stay on disk.',
            error
          ]
            .filter(Boolean)
            .join('\n')}
          actions={[
            {
              label: removeLabel,
              destructive: true,
              disabled: busy,
              skipAutoClose: true,
              onPress: () => void remove()
            }
          ]}
          onClose={() => {
            if (!busy) {
              setRemoving(undefined)
            }
          }}
        />
        {canManage && (
          <MobileCodexToolbar
            native={native}
            switching={switching}
            toggleView={() => void toggleView()}
            addProject={() => setAdding(true)}
            startChat={() => {
              if (legacy) {
                notify(t('codexHost.restart', 'Restart desktop Orca to start a new chat.'))
                return
              }
              setExpanded((old) => new Set([...old, 'chats']))
              select(chatDraft('chats', zh))
            }}
          />
        )}
        <GestureHandlerRootView key={orderVersion}>
          <MobileCodexOrder
            items={sections}
            enabled={canManage && !filter}
            canMove={(section) => list.projects.some((project) => project.id === section.id)}
            move={(change) => move('project', change)}
            render={renderSection}
          />
        </GestureHandlerRootView>
      </>
    )
  }
}
