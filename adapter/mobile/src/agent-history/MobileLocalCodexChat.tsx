import { useMobileCodexPresence } from './MobileCodexIdle'
import { useMobileCodexDraftScope } from './use-mobile-codex-draft-scope'
import { MobileCodexWorkspaceSidebar, MobileCodexTabSheets } from './MobileCodexWorkspaceSidebar'
import { useLocalCodexCompact } from '../../../src/shared/ai-vault/use-local-codex-compact'
import type { CodexWorkspaceTabs } from './use-codex-workspace-tabs'
import { MobileCodexWorkspaceFiles, CodexFileMenu } from './MobileCodexWorkspaceFiles'
import { useMobileCodexWorkspace } from './use-mobile-codex-workspace'
import { MobileNativeChatForkContext } from '../session/native-chat/history/use-mobile-native-chat-fork'
import { useMobileCodexPage } from './use-mobile-codex-page'
import { MobileCodexTools } from './MobileCodexTools'
import { MobileMessageRailContext } from '../session/native-chat/transcript/viewport/MobileMessageRail'
import { useCodexInputHistory } from './MobileCodexInputHistory'
import { chatDraft, startDraftChat } from '../../../src/shared/ai-vault/local-codex-draft'
import {
  visibleCodexState,
  LOCAL_CODEX_MOBILE_SEND,
  type LocalCodexProject,
  type LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { MobileLocalCodexEditor, MobileCodexSettings } from './MobileLocalCodexEditor'
import {
  openQueueEditor,
  type Editor,
  type QueueTarget
} from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { useMemo, useRef, useState } from 'react'
import { ActivityIndicator, View, type HostInstance } from 'react-native'
import { ListRow } from '../components/list/ListGroup'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, MoreHorizontal } from 'lucide-react-native'
import { MobileSessionTabMark } from '../session/tabs/MobileSessionTabMark'
import { MobileSessionFrame, MobileSessionBar } from '../session/MobileSessionFrame'
import { MobileSessionTitleBlock } from '../session/MobileSessionTitleBlock'
import { MobileSessionTabsButton } from '../session/tabs/MobileSessionTabsButton'
import { useMobileSessionSidebar } from '../session/tabs/use-mobile-session-sidebar'
import { useResponsiveLayout } from '../layout/responsive-layout'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import {
  useMobileChatDictation,
  MobileChatDictationScope
} from '../session/use-mobile-chat-dictation'
import { editMobileNativeChatDraft } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import { HOST_INDEX_ROUTE } from '../navigation/host-stack-navigation'
import { useMobileSessionKeyboardLift } from '../terminal/session/input-controls/use-mobile-session-keyboard-lift'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { TransientToast, useTransientToast } from '../components/feedback/TransientToast'
import { useMobileNativeChatQueueFollowUps } from '../session/native-chat/preferences/use-mobile-native-chat-queue-follow-ups'
import { useHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import { MobileNativeChatRowOverlaysHost } from '../session/native-chat/transcript/message-actions/MobileNativeChatRowOverlaysHost'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { agentStateLabel } from '../worktree/agent-lineage/agent-row-display'
import { manageDesktop, setQueueFollowUps, readCodexOriginal } from './mobile-local-codex'
import { MobileLocalCodexComposer } from './MobileLocalCodexComposer'
import { codexRewindSurface } from '../../../src/shared/ai-vault/local-codex-rewind'

export function MobileLocalCodexChat({
  client,
  hostId,
  thread,
  siblings,
  project,
  tabs,
  catalog,
  select,
  back
}: {
  client: RpcClient
  hostId: string
  siblings: LocalCodexThread[]
  project?: LocalCodexProject
  catalog?: { projects: LocalCodexProject[]; threads: LocalCodexThread[] }
  tabs: CodexWorkspaceTabs
  select: (row: LocalCodexThread) => void
  thread: LocalCodexThread
  back: () => void
}) {
  const zh = useMobileUiLocale().startsWith('zh')
  const t = useMobileTranslation()
  const id = thread.id
  const imageSource = useMemo(
    () => ({
      client,
      worktreeId: id,
      readOriginal: (key: string, signal: AbortSignal) => readCodexOriginal(client, id, key, signal)
    }),
    [client, id]
  )
  const canSend =
    useHostProtocolGates().hostCapabilities.includes(LOCAL_CODEX_MOBILE_SEND) && !thread.archived
  const queue = useMobileNativeChatQueueFollowUps(
    client,
    client.getState() === 'connected',
    id,
    null,
    canSend
  )
  const [modelRequest, requestModel] = useState<{ id: string; sequence: number } | null>(null)
  const [editor, setEditor] = useState<Editor>()
  const [menu, setMenu] = useState(false)
  const [saving, setSaving] = useState(false)
  const { message, showToast } = useTransientToast()
  async function changeDefault(value: boolean) {
    if (saving || !canSend) {
      return
    }
    setSaving(true)
    try {
      const saved = await setQueueFollowUps(client, value)
      if (!saved) {
        throw new Error('Preference unavailable')
      }
      showToast(zh ? '已更新电脑和手机的默认发送方式' : 'Updated the default on desktop and mobile')
    } catch {
      showToast(zh ? '保存发送设置失败' : 'Could not save the send setting')
    } finally {
      setSaving(false)
    }
  }
  const scope = useMobileCodexDraftScope(hostId, id)
  const keyboardLift = useMobileSessionKeyboardLift(useSafeAreaInsets().bottom)
  const sidebar = useMobileSessionSidebar(useResponsiveLayout().isWideLayout)
  const dictation = useMobileChatDictation({
    client,
    connected: client.getState() === 'connected',
    hostId,
    onBack: back,
    route: {
      key: 'local-codex:' + hostId + ':' + id,
      name: HOST_INDEX_ROUTE,
      title: thread.title,
      paneKey: undefined,
      href: '/h/' + encodeURIComponent(hostId)
    },
    draft: { key: scope, edit: (update) => editMobileNativeChatDraft(scope, update) }
  })
  const draft = thread.draftTarget
  const { mounted, page, setPage, failed, paging, olderFailed, earlier } = useMobileCodexPage(
    client,
    id,
    draft
  )
  const workspace = useMobileCodexWorkspace({
    thread,
    siblings,
    scope,
    project,
    tabs,
    page: draft ? undefined : page,
    client,
    zh,
    canSend,
    select,
    notify: showToast
  })
  const { tools, file, readable } = workspace
  const target =
    thread.group === 'chats' ? 'chats' : project?.revision && project.root ? project : undefined
  const canStart = !!target && canSend && client.getState() === 'connected'
  const history = useCodexInputHistory(client, id, draft ? undefined : page, showToast)
  const title = page?.title ?? thread.title
  const compression = useLocalCodexCompact(
    id,
    page,
    canSend ? workspace.manage : undefined,
    zh,
    showToast
  )
  const { compacting, compactLabel } = compression
  const idleApi = canSend && !draft ? workspace.manage : undefined
  useMobileCodexPresence(id, scope, idleApi, page?.latestTurnId)
  const compact = compression.tryCompact
  function onQueue(row: QueueTarget, remove: boolean) {
    void openQueueEditor((action) => manageDesktop(client, action), id, row, remove, zh)
      .then(setEditor)
      .catch((error) => showToast(String(error)))
  }
  const { presentation, swipe, press, active } = workspace
  const moreRef = useRef<HostInstance>(null)
  const openMenu = () => {
    if (canSend && !saving) {
      setMenu(true)
    }
  }
  const panel = (
    <MobileCodexWorkspaceSidebar
      {...{
        client,
        hostId,
        project,
        tabs,
        thread,
        sidebar,
        file,
        readable,
        canStart,
        back,
        select
      }}
      presentation={presentation}
      catalog={catalog}
      setFile={workspace.setFile}
      changes={() => tools.openSection('changes')}
      newTab={() => workspace.setSheet('new')}
    />
  )
  return (
    <MobileSessionFrame sidebar={sidebar} cardLabel={title} panel={panel}>
      <MobileSessionBar
        gesture={swipe.gesture}
        leading={
          <NavBarButton
            accessibilityLabel={zh ? '返回' : 'Back'}
            icon={ChevronLeft}
            onPress={press(file ? workspace.leaveFile : dictation.back)}
          />
        }
        title={
          <MobileSessionTitleBlock
            title={file ? workspace.title : title}
            accessibilityLabel={file ? workspace.title : title}
            swipe={swipe}
            forked={active?.tab.type === 'agent-session' && active.tab.forked}
            leading={active ? <MobileSessionTabMark row={active} size={16} /> : undefined}
            subtitle={
              file
                ? thread.project
                : visibleCodexState(page?.activity) === 'waiting'
                  ? zh
                    ? '等待输入'
                    : 'Waiting for input'
                  : thread.project || (page ? agentStateLabel(page.activity.state, t) : 'Codex')
            }
            status={null}
            showConnectionRetry={false}
            onRetry={back}
            onPress={canSend && !file && !draft ? press(openMenu) : undefined}
          />
        }
        trailing={
          <>
            {file?.kind === 'preview' && (
              <CodexFileMenu
                {...workspace.fileActions}
                insert={workspace.insertFile}
                zh={zh}
                notify={showToast}
              />
            )}
            {!canSend && page && history.button}
            {!file && canSend && !draft && (
              <NavBarButton
                ref={moreRef}
                active={menu}
                accessibilityLabel={t('session.header.moreActions', 'More session actions')}
                icon={MoreHorizontal}
                onPress={press(openMenu)}
              />
            )}
            <MobileSessionTabsButton
              tabs={presentation.entries}
              activeTabId={presentation.activeId}
              active={sidebar.docked && sidebar.open}
              onPress={press(sidebar.toggle)}
            />
          </>
        }
      />
      <MobileCodexTools tools={tools} zh={zh} />
      <MobileCodexSettings
        id={id}
        manage={workspace.manage}
        fork={workspace.fork?.forkLatest}
        sideChats={() => tools.openSection('sideChats')}
        anchorRef={moreRef}
        changes={() => tools.openSection('changes')}
        tasks={() => tools.openSection('tasks')}
        usage={() => tools.openSection('usage')}
        history={() => workspace.setSheet('history')}
        inputs={history.open}
        menu={menu}
        zh={zh}
        queue={queue}
        compactLabel={compactLabel}
        compact={compact}
        changeDefault={changeDefault}
        close={() => setMenu(false)}
        rename={() => setEditor({ kind: 'rename', id, title, previous: title })}
        model={() => requestModel((old) => ({ id: 'model', sequence: (old?.sequence ?? 0) + 1 }))}
      />
      <MobileCodexTabSheets
        menu={workspace.sheet}
        close={() => workspace.setSheet(undefined)}
        project={target}
        siblings={siblings}
        canStart={canStart}
        select={(row) => {
          workspace.leaveFile()
          select(row)
        }}
      />
      {file && (
        <MobileCodexWorkspaceFiles
          pane={file}
          download={workspace.fileActions.download}
          hostId={hostId}
          notify={showToast}
          id={id}
          manage={workspace.manage}
          zh={zh}
          pick={workspace.openFile}
          preview={workspace.preview}
          presentationFile={workspace.presentationFile}
        />
      )}
      {!page ? (
        failed ? (
          <ListRow title={zh ? '暂时无法读取，正在重试' : 'Cannot read chat. Retrying…'} />
        ) : (
          <ActivityIndicator />
        )
      ) : (
        <View style={{ flex: 1, minHeight: 0, display: file ? 'none' : 'flex' }}>
          <MobileNativeChatForkContext value={workspace.fork}>
            <MobileMessageRailContext value={draft ? null : history.rail}>
              <MobileChatDictationScope dictation={dictation} client={client}>
                <MobileNativeChatRowOverlaysHost
                  rewind={canSend ? codexRewindSurface(id, page, setEditor) : undefined}
                  imageSource={imageSource}
                  conversation={{ surfaceId: scope, sessionId: id }}
                  linkOpenMode="ask"
                >
                  <MobileLocalCodexComposer
                    sideChat={workspace.fork?.sideChat}
                    newChat={
                      !draft && canStart && target ? () => select(chatDraft(target, zh)) : undefined
                    }
                    openPicker={(id) =>
                      requestModel((old) => ({ id, sequence: (old?.sequence ?? 0) + 1 }))
                    }
                    hostId={hostId}
                    itemNavigation={history.navigation}
                    onOpenFile={tools.preview}
                    onAttachFiles={
                      readable ? () => workspace.setFile({ kind: 'files' }) : undefined
                    }
                    startChat={
                      draft
                        ? (request, text, images) =>
                            startDraftChat(
                              draft,
                              (action) => manageDesktop(client, action),
                              page.presentation,
                              (row) => {
                                if (mounted.current) {
                                  select(row)
                                }
                              },
                              request,
                              text,
                              images
                            )
                        : undefined
                    }
                    compact={compact}
                    compacting={compacting}
                    onQueue={onQueue}
                    modelRequest={modelRequest}
                    updatePage={setPage}
                    mic={dictation.mic}
                    keyboardInset={keyboardLift}
                    key={scope}
                    notify={showToast}
                    client={client}
                    id={id}
                    scope={scope}
                    page={page}
                    archived={thread.archived}
                    olderPages={paging ? 'loading' : olderFailed ? 'failed' : 'idle'}
                    earlier={() => void earlier()}
                  />
                </MobileNativeChatRowOverlaysHost>
              </MobileChatDictationScope>
            </MobileMessageRailContext>
          </MobileNativeChatForkContext>
        </View>
      )}
      {editor && (
        <MobileLocalCodexEditor
          initial={editor}
          manage={(action) => manageDesktop(client, action)}
          close={() => setEditor(undefined)}
          zh={zh}
          notify={showToast}
        />
      )}
      {history.sheet}
      <TransientToast message={message} bottomInset={80} lift={keyboardLift} />
    </MobileSessionFrame>
  )
}
