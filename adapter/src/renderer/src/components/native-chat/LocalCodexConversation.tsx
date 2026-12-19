import { sideChatThread } from '../../../../shared/ai-vault/use-local-codex-fork'
import { LocalCodexWorkspace, useDesktopCodexFork } from './LocalCodexWorkspace'
import { useLocalCodexCompact } from '../../../../shared/ai-vault/use-local-codex-compact'
import { chatDraft } from '../../../../shared/ai-vault/local-codex-draft'
import { useLocalCodexGoal } from '../../../../shared/ai-vault/use-local-codex-goal'
import { NativeChatThreadGoalBanner } from './session/goals/NativeChatThreadGoalBanner'
import { NativeChatRewindContext } from './messages/actions/native-chat-rewind-context'
import { codexRewindSurface } from '../../../../shared/ai-vault/local-codex-rewind'
import { LocalCodexPanel, CodexPanelToggle } from './LocalCodexPanel'
import { useLocalCodexTabs } from './LocalCodexTabs'
import { useCodexPanel, LocalCodexSplit, type Props, type PaneProps } from './LocalCodexSplit'
import { NativeChatForkContext } from './messages/actions/native-chat-fork-context'
import { nativeChatForkCommand } from './composer/submit/use-native-chat-structured-composer-transport'
import { useAppStore } from '@/store'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { routeNativeChatHref } from '../../../../shared/native-chat/file-access/native-chat-href-routing'
import { LocalCodexViewActions, LocalCodexTitleBar } from './LocalCodexViewActions'
import { useLocalCodexSelection } from './local-codex-selection'
import { useLocalCodexTools } from '../../../../shared/ai-vault/use-local-codex-tools'
import { CodexImageThread } from './media/images/use-codex-originals'
import { useLocalCodexHistory } from './use-local-codex-history'
import { useLocalCodexDraft } from './use-local-codex-draft'
import { visibleCodexState } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { toast } from 'sonner'
import { LocalCodexEditor } from './LocalCodexEditor'
import {
  openQueueEditor,
  type Editor
} from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { NativeChatPaneFileDropSurface } from './attachments/intake/NativeChatPaneFileDropSurface'
import { LocalCodexComposer } from './LocalCodexComposer'
import { LocalCodexQuestion } from './LocalCodexQuestion'
import { ActivityLabel } from './local-codex-sync'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useIntlLocale } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { NativeChatSurface, NativeChatSurfaceFindBar } from './NativeChatSurface'
import { useNativeChatSurface } from './use-native-chat-surface'
import type { NativeChatComposerHandle } from './composer/native-chat-composer-types'
import type { NativeChatMessageListHandle } from './messages/actions/use-native-chat-reveal-latest'
import { LocalCodexTranscript } from './LocalCodexTranscript'
import { NativeChatSettingsButton } from './appearance/NativeChatSettingsButton'
import { NativeChatDock, NativeChatDockTranscript } from './pane/dock/NativeChatDock'

export default function LocalCodexConversation(props: Props) {
  const panel = useCodexPanel()
  return <CodexPane {...props} panel={panel} focused={!panel.open || !panel.focusSide} />
}
function CodexPane(props: PaneProps) {
  const [generation, refresh] = useState(0)
  return (
    <CodexImageThread value={props.thread.id}>
      <Conversation
        key={`${props.thread.id}:${generation}`}
        {...props}
        reload={generation > 0}
        refresh={() => refresh((v) => v + 1)}
      />
    </CodexImageThread>
  )
}

function Conversation({
  api,
  thread,
  focused,
  panel,
  openInPanel,
  openInPane,
  close,
  tabs,
  explorerMount,
  refresh,
  reload
}: PaneProps & { refresh: () => void; reload: boolean }) {
  const zh = useIntlLocale().startsWith('zh')
  const draft = thread.draftTarget
  const history = useLocalCodexHistory(api, thread.id, !!draft, reload)
  const { page, setPage, failed } = history
  const [linkFailed, setLinkFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const mounted = useRef(false)
  const transport = useLocalCodexDraft(draft, api, page, setPage, mounted)
  const transcriptRef = useRef<NativeChatMessageListHandle>(null)
  const composerRef = useRef<NativeChatComposerHandle>(null)
  const [editor, setEditor] = useState<Editor>()
  const title = page?.title ?? thread.title
  const compression = useLocalCodexCompact(thread.id, page, api.manage, zh, toast)
  const writable = !!api.send && !thread.archived && !!thread.group
  const selection = useLocalCodexSelection()
  const manage =
    !draft && writable && page && !failed && page.presentation?.modelStatus !== 'restricted'
      ? api.manage
      : undefined
  const openThread = async (id: string, side = false, label?: string) => {
    const found = side
      ? sideChatThread(thread, id, zh, label)
      : (tabs.chats.find((r) => r.sideParent && r.id === id) ??
        (await api.list()).threads.find((row) => row.id === id))
    if (found && mounted.current) {
      const show = (side && panel?.beside) || openInPane || selection?.open
      show?.(found)
    }
    return found
  }
  const { fork, sideChat, bridgeFork } = useDesktopCodexFork(
    thread.id,
    page,
    thread.sideParent ? undefined : manage,
    openThread,
    toast.error,
    zh
  )
  const fileAccess = thread.group === 'chats' ? undefined : manage
  const file = fileAccess ? tabs.file : null
  const rewind = useMemo(
    () => (manage ? codexRewindSurface(thread.id, page, setEditor) : undefined),
    [manage, thread.id, page]
  )
  const goal = useLocalCodexGoal(thread.id, page, manage, setPage, toast.error, zh)
  const newChat =
    manage && thread.group && selection
      ? async () => {
          if (thread.group === 'chats') {
            selection.open(chatDraft('chats', zh))
            return true
          }
          const project = (await api.list()).projects.find((p) => p.id === thread.group)
          if (!project?.revision || !mounted.current) {
            return false
          }
          selection.open(chatDraft(project, zh))
          return true
        }
      : undefined
  const openFile =
    openInPanel ??
    (panel?.open ? panel.file : (path: string, line = 1) => tabs.openFile(thread.id, path, line))
  const insert = (path: string, line: number) => {
    tabs.showChat()
    composerRef.current?.appendText(
      ` @${path.includes(' ') ? JSON.stringify(path) : path}${line > 1 ? `#L${line}` : ''} `
    )
  }
  const openFiles = fileAccess ? () => useAppStore.getState().showRightSidebarFiles() : null
  const tools = useLocalCodexTools({
    fork: bridgeFork,
    page,
    id: thread.id,
    zh,
    manage: api.manage,
    openFiles,
    insert: (text) => composerRef.current?.appendText(` ${text}`),
    openProjectFile: openFile
  })
  const surface = useNativeChatSurface({
    tabId: `local-history-${thread.id}`,
    sessionId: thread.id,
    isVisible: !file,
    isFocusedGroup: focused,
    composerRef,
    transcriptRef,
    fileLinkContext: null,
    composerReady: writable && !!page,
    conversationShown: !!page
  })
  const { rootRef: root, onLinkClick: fallback } = surface
  // Changing the link context remounts Markdown words and restarts their fade on every delta.
  const preview = useRef(tools.preview)
  useLayoutEffect(() => {
    preview.current = tools.preview
  }, [tools.preview])
  const onLinkClick = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) => {
      if (!href || routeNativeChatHref(href).kind !== 'file') {
        return fallback?.(event, href)
      }
      event.preventDefault()
      event.stopPropagation()
      preview.current(href)
    },
    [fallback]
  )
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [root])
  const back = openInPane
    ? zh
      ? '关闭旁支'
      : 'Close side chat'
    : zh
      ? '返回工作区'
      : 'Back to workspace'
  const workspace = (
    <NativeChatPaneFileDropSurface className="relative flex h-full min-h-0 min-w-0 w-full">
      <LocalCodexWorkspace
        {...{ tabs, thread, title, close, explorerMount, zh }}
        manage={fileAccess}
        loading={!page && !failed}
        openThread={openThread}
        embedded={!!openInPane}
        openFile={openFile}
        insert={insert}
      >
        <NativeChatForkContext.Provider value={fork}>
          <NativeChatSurface
            surface={!draft && writable && api.manage ? { ...surface, onLinkClick } : surface}
            working={visibleCodexState(page?.activity) === 'working'}
            className={
              writable ? 'relative' : 'relative [&_[data-native-chat-reply-action]]:hidden'
            }
            data-native-chat-read-only={writable ? undefined : ''}
            data-local-codex-conversation=""
          >
            <LocalCodexTitleBar
              {...{ back, close, title, thread, api, zh, writable, page, tools, compression }}
              colorScheme={surface.appearance.colorScheme}
              rename={() => setEditor({ kind: 'rename', id: thread.id, title, previous: title })}
            >
              {panel && manage && <CodexPanelToggle panel={panel} />}
              {!draft && page && <ActivityLabel activity={page.activity} compact />}
              <LocalCodexViewActions
                zh={zh}
                expanded={expanded}
                setExpanded={setExpanded}
                openFind={surface.find.open}
                refresh={refresh}
              />
              <NativeChatSettingsButton followUps={writable} />
              {!draft && !thread.archived && thread.group && api.openDesktop && (
                <Button
                  size="icon-xs"
                  variant="pane-title"
                  aria-label={zh ? '在 Codex 桌面端打开' : 'Open in Codex Desktop'}
                  title={zh ? '在 Codex 桌面端打开' : 'Open in Codex Desktop'}
                  onClick={() => {
                    setLinkFailed(false)
                    void api.openDesktop?.(thread.id).catch(() => setLinkFailed(true))
                  }}
                >
                  <ExternalLink size={14} />
                </Button>
              )}
            </LocalCodexTitleBar>
            {linkFailed && (
              <p role="alert" className="px-4 py-2 text-xs text-destructive">
                {zh ? '无法在桌面端打开此会话。' : 'Could not open in Codex Desktop.'}
              </p>
            )}
            {page?.partial && (
              <p className="px-4 py-1 text-xs text-muted-foreground">
                {zh
                  ? '部分早期记录、附件或过长内容未显示。'
                  : 'Some earlier history, attachments or long output is unavailable.'}
              </p>
            )}
            <NativeChatDockTranscript>
              <NativeChatSurfaceFindBar surface={surface} isVisible />
              <NativeChatRewindContext.Provider value={rewind}>
                <LocalCodexTranscript
                  history={history}
                  threadId={thread.id}
                  expanded={expanded}
                  transcriptRef={transcriptRef}
                  zh={zh}
                />
              </NativeChatRewindContext.Provider>
            </NativeChatDockTranscript>
            {api.send && transport.send && writable && (
              <NativeChatDock>
                {goal?.goal && (
                  <NativeChatThreadGoalBanner
                    goal={goal.goal}
                    pending={goal.locked}
                    hostChanges
                    isVisible={!file}
                    sendUnavailable={failed}
                    runningTurn={goal.runningTurn}
                    onChange={(change) => void goal.change(change)}
                  />
                )}
                <LocalCodexQuestion
                  send={api.send}
                  api={api.questions}
                  id={thread.id}
                  idleQueue={page?.idleQueue}
                  enabled={
                    !!page &&
                    !failed &&
                    (!!page.hasQuestions ||
                      page.activity.lifecycle?.state === 'working' ||
                      page.activity.state === 'waiting' ||
                      page.activity.state === 'permission')
                  }
                  onQueue={
                    api.manage
                      ? (row, remove) => {
                          if (api.manage) {
                            void openQueueEditor(api.manage, thread.id, row, remove, zh)
                              .then(setEditor)
                              .catch((e) => toast.error(e.message))
                          }
                        }
                      : undefined
                  }
                >
                  <LocalCodexComposer
                    goal={goal}
                    newChat={newChat}
                    fork={nativeChatForkCommand({ fork, sideChat }, false, 'codex')}
                    sideChat={sideChat}
                    compact={compression.compact}
                    composerRef={composerRef}
                    threadId={thread.id}
                    send={transport.send}
                    setModel={transport.setModel}
                    updatePage={setPage}
                    suggestion={api.suggestion}
                    page={page}
                    disabled={!page || failed}
                  />
                </LocalCodexQuestion>
              </NativeChatDock>
            )}
            {editor && api.manage && (
              <LocalCodexEditor
                initial={editor}
                manage={api.manage}
                zh={zh}
                close={() => setEditor(undefined)}
              />
            )}
          </NativeChatSurface>
        </NativeChatForkContext.Provider>
      </LocalCodexWorkspace>
    </NativeChatPaneFileDropSurface>
  )
  if (!panel) {
    return workspace
  }
  return (
    <LocalCodexSplit
      panel={panel}
      sidebar={
        panel.open && manage && page ? (
          <LocalCodexPanel {...{ panel, thread, page, manage, zh, insert }} fork={bridgeFork}>
            {panel.active.kind === 'chat' && (
              <SidePane
                key={panel.active.thread.id}
                thread={panel.active.thread}
                panel={panel}
                api={api}
              />
            )}
          </LocalCodexPanel>
        ) : null
      }
    >
      {workspace}
    </LocalCodexSplit>
  )
}

function SidePane({
  thread,
  panel,
  api
}: Pick<Props, 'api' | 'thread'> & { panel: ReturnType<typeof useCodexPanel> }) {
  const tabs = useLocalCodexTabs()
  return (
    <CodexPane
      thread={thread}
      api={api}
      focused={panel.focusSide}
      tabs={tabs}
      explorerMount={null}
      close={() => panel.close(panel.active)}
      openInPane={panel.beside}
      openInPanel={panel.file}
    />
  )
}
