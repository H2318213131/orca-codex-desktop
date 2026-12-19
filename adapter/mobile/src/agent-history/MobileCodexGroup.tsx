import { Fragment, type Dispatch, type SetStateAction } from 'react'
import { Pin, Archive, Folder, GitBranch, History } from 'lucide-react-native'
import {
  defaultRecentRange,
  recentRangeLabel
} from '../../../src/shared/ai-vault/local-codex-recent'
import { View } from 'react-native'
import { spacing } from '../theme/mobile-theme'
import { workspaceBands } from '../../../src/shared/ai-vault/local-codex-placement'
import type { WrapReorderTarget } from '../components/reorder/DragReorderRow'
import { MobileCodexOrder } from './MobileCodexOrder'
import { suppressTouchRelease } from '../components/sheets/suppress-touch-release'
import { MobileLocalCodexRow } from './MobileLocalCodexRow'
import type { DragReorderMove } from '../components/reorder/drag-reorder-positions'
import { SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { formatAgentTypeLabel } from '../../../src/shared/agent-status/presentation/agent-type-label'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type {
  LocalCodexList,
  LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
export function MobileCodexGroup({
  section: { id, title, items },
  wrapProject,
  sortable,
  hostPath,
  list,
  canManage,
  expanded,
  filter,
  unread,
  client,
  select,
  move,
  setExpanded,
  setMenuId
}: {
  section: { id: string; title: string; items: LocalCodexThread[] }
  wrapProject: WrapReorderTarget
  sortable: boolean
  hostPath?: string
  list: LocalCodexList
  canManage: boolean
  expanded: Set<string>
  filter: string
  unread: Set<string>
  client: RpcClient
  select: (row: LocalCodexThread) => void
  move: (kind: 'thread', change: DragReorderMove) => boolean
  setExpanded: Dispatch<SetStateAction<Set<string>>>
  setMenuId: (id: string) => void
}) {
  const locale = useMobileUiLocale()
  const t = useMobileTranslation()
  const codex = formatAgentTypeLabel('codex')
  const zh = locale.startsWith('zh')
  const colors = useMobileColors()
  const native = !!list.workspaceView
  const project = list.projects.find((p) => p.id === id)
  const root = hostPath ?? project?.root
  const stateKey = hostPath ? JSON.stringify([hostPath, id]) : id
  const open = !!hostPath || !!filter || expanded.has(stateKey)
  const recent = id === 'recent'
  const menu =
    canManage && (recent || project?.revision)
      ? () => {
          suppressTouchRelease()
          setMenuId(id)
        }
      : undefined
  const rangeLabel = recentRangeLabel(list.recentRange ?? defaultRecentRange, zh)
  const Icon = recent ? History : id === 'pinned' ? Pin : id === 'archived' ? Archive : Folder
  const unseen = items.filter((row) => unread.has(row.id)).length
  return (
    <Fragment key={id}>
      {!hostPath &&
        wrapProject(
          <SectionHeader
            onLongPress={sortable ? undefined : menu}
            title={title}
            count={items.length}
            icon={<Icon size={14} color={colors.textSecondary} />}
            trailing={
              unseen
                ? zh
                  ? unseen + ' 未读'
                  : unseen + ' unread'
                : recent
                  ? rangeLabel
                  : undefined
            }
            expanded={open}
            onToggle={
              filter
                ? undefined
                : () =>
                    setExpanded((old) => {
                      const next = new Set(old)
                      if (next.has(stateKey)) {
                        next.delete(stateKey)
                      } else {
                        next.add(stateKey)
                      }
                      return next
                    })
            }
          />,
          menu
        )}
      {open &&
        workspaceBands(items, native && !filter && !recent, root).map((band) => {
          const bandId = JSON.stringify([stateKey, band.key])
          const lines = (
            <MobileCodexOrder
              key={bandId}
              items={band.items}
              enabled={canManage && !filter && id !== 'archived' && !recent}
              move={(change) => move('thread', change)}
              render={(row, wrapChat, sortable) => (
                <MobileLocalCodexRow
                  wrapChat={wrapChat}
                  native={native}
                  projectLabel={
                    recent || id === 'pinned'
                      ? row.project || (row.group === 'chats' ? (zh ? '聊天' : 'Chats') : codex)
                      : undefined
                  }
                  client={client}
                  row={row}
                  sortable={sortable}
                  key={row.id}
                  strong={unread.has(row.id)}
                  subtitle={
                    row.access
                      ? t('sourceControl.folder.statusUnavailable', 'Unavailable')
                      : codex + ' · ' + new Date(row.updated).toLocaleString(locale)
                  }
                  onPress={() => select(row)}
                />
              )}
            />
          )
          if (!band.label) {
            return lines
          }
          const collapsed = expanded.has(bandId)
          const BandIcon =
            band.kind === 'history' ? History : band.kind === 'git' ? GitBranch : Folder
          return (
            <View key={bandId} style={{ marginLeft: spacing.lg }}>
              <SectionHeader
                title={band.label}
                count={band.items.length}
                icon={<BandIcon size={14} color={colors.textSecondary} />}
                expanded={!collapsed}
                onToggle={() =>
                  setExpanded((old) => {
                    const next = new Set(old)
                    if (collapsed) {
                      next.delete(bandId)
                    } else {
                      next.add(bandId)
                    }
                    return next
                  })
                }
              />
              {!collapsed && lines}
            </View>
          )
        })}
    </Fragment>
  )
}
