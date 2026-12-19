import { useSharedNow } from '../hooks/use-now'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { suppressTouchRelease } from '../components/sheets/suppress-touch-release'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Archive, ArchiveRestore, ChevronRight, Pencil, Pin, PinOff } from 'lucide-react-native'
import { changePin, pinLabel } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import {
  LOCAL_CODEX_MOBILE_SEND,
  visibleCodexState,
  type LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import type { Editor } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { AgentStateDot } from '../agents/presentation/AgentStateDot'
import { WorktreeAgentRow } from '../worktree/agent-lineage/presentation/WorktreeAgentRow'
import { mobileCodexRow } from './mobile-codex-sections'
import { ListRow } from '../components/list/ListGroup'
import type { WrapReorderTarget } from '../components/reorder/DragReorderRow'
import { useHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileLocalCodexEditor } from './MobileLocalCodexEditor'
import { manageDesktop } from './mobile-local-codex'
export function MobileLocalCodexRow({
  native,
  projectLabel,
  wrapChat,
  client,
  row,
  strong,
  sortable,
  subtitle,
  onPress
}: {
  client: RpcClient
  native?: boolean
  projectLabel?: string
  wrapChat: WrapReorderTarget
  row: LocalCodexThread
  sortable?: boolean
  strong: boolean
  subtitle?: string
  onPress: () => void
}) {
  const [editor, setEditor] = useState<Editor>()
  const zh = useMobileUiLocale().startsWith('zh')
  const colors = useMobileColors()
  const now = useSharedNow()
  const [menu, setMenu] = useState<'open' | 'closing'>()
  const [busy, setBusy] = useState(false)
  const canManage =
    useHostProtocolGates().hostCapabilities.includes(LOCAL_CODEX_MOBILE_SEND) &&
    !row.access &&
    !row.draftTarget
  async function archive() {
    if (busy) {
      return
    }
    setBusy(true)
    const result = await manageDesktop(client, {
      kind: 'archive',
      id: row.id,
      archived: !row.archived
    }).catch(() => null)
    setBusy(false)
    if (result?.status !== 'ok') {
      Alert.alert(
        zh ? '未能更新 Orca 归档，请重试' : 'Could not update the Orca archive. Try again.'
      )
    }
  }
  async function pin() {
    if (busy) {
      return
    }
    setBusy(true)
    const error = await changePin((action) => manageDesktop(client, action), row, zh)
    setBusy(false)
    if (error) {
      Alert.alert(error)
    }
  }
  const rename = () =>
    setEditor({ kind: 'rename', id: row.id, title: row.title, previous: row.title })
  const openMenu = canManage
    ? () => {
        suppressTouchRelease()
        setMenu('open')
      }
    : undefined
  return (
    <>
      {wrapChat(
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            {native && !row.access ? (
              <WorktreeAgentRow
                agent={mobileCodexRow(row, projectLabel)}
                displayState={visibleCodexState(row.activity)}
                depth={1}
                now={now}
                unvisited={strong}
                onPress={onPress}
                onLongPress={sortable ? undefined : openMenu}
              />
            ) : (
              <ListRow
                title={row.title || row.id}
                strong={strong}
                subtitle={
                  visibleCodexState(row.activity) === 'waiting'
                    ? zh
                      ? '等待输入'
                      : 'Waiting for input'
                    : projectLabel && subtitle
                      ? `${projectLabel} · ${subtitle}`
                      : subtitle
                }
                leading={<AgentStateDot state={visibleCodexState(row.activity)} />}
                disabled={!!row.access}
                onPress={onPress}
                onLongPress={sortable ? undefined : openMenu}
              />
            )}
          </View>
          {!native && !!subtitle && !row.access && (
            <Pressable
              accessible={false}
              onPress={onPress}
              onLongPress={sortable ? undefined : openMenu}
              style={{ alignSelf: 'stretch', justifyContent: 'center', paddingRight: 16 }}
            >
              <ChevronRight size={15} color={colors.textMuted} strokeWidth={2.2} />
            </Pressable>
          )}
        </View>,
        openMenu
      )}
      {menu && (
        <ActionSheetModal
          visible={menu === 'open' && canManage}
          onAfterClose={() => setMenu(undefined)}
          title={row.title}
          onClose={() => setMenu('closing')}
          actions={[
            ...(row.archived
              ? []
              : [
                  {
                    label: pinLabel(row.pinned, zh),
                    icon: row.pinned ? PinOff : Pin,
                    disabled: busy,
                    closeBeforePress: true,
                    onPress: () => void pin()
                  }
                ]),
            {
              label: zh ? '重命名会话' : 'Rename chat',
              icon: Pencil,
              closeBeforePress: true,
              onPress: rename
            },
            ...(row.sideParent
              ? []
              : [
                  {
                    label: row.archived
                      ? zh
                        ? '恢复会话'
                        : 'Restore chat'
                      : zh
                        ? '仅在 Orca 归档'
                        : 'Archive in Orca',
                    icon: row.archived ? ArchiveRestore : Archive,
                    disabled: busy,
                    closeBeforePress: true,
                    onPress: () => void archive()
                  }
                ])
          ]}
        />
      )}
      {editor && (
        <MobileLocalCodexEditor
          initial={editor}
          manage={(action) => manageDesktop(client, action)}
          close={() => setEditor(undefined)}
          zh={zh}
          notify={() => {}}
        />
      )}
    </>
  )
}
