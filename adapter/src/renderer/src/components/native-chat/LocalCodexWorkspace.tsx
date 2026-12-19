import { useMemo, type ReactNode } from 'react'
import { toast } from 'sonner'
import { createPortal } from 'react-dom'
import { useLocalCodexFork } from '../../../../shared/ai-vault/use-local-codex-fork'
import type { Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import type { LocalCodexThread } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { LocalCodexTabs, type CodexTabs } from './LocalCodexTabs'
import { LocalCodexFiles, LocalCodexPreview } from './LocalCodexFiles'
import type { NativeChatPaneFork } from './messages/actions/use-native-chat-fork'
import type { NativeChatSideChat } from './messages/actions/use-native-chat-side-chat'

export function useDesktopCodexFork(
  ...[id, page, manage, open, notify, zh]: Parameters<typeof useLocalCodexFork>
) {
  const bridgeFork = useLocalCodexFork(id, page, manage, open, notify, zh)
  const fork = useMemo(() => {
    const rowAction = bridgeFork && {
      support: bridgeFork.support,
      pendingItemId: bridgeFork.pendingItemId,
      request: async (item: string) => {
        const sessionId = await bridgeFork.submit(item)
        return sessionId ? { chat: { sessionId, executionHostId: 'local' as const } } : undefined
      }
    }
    const fork: NativeChatPaneFork | undefined =
      bridgeFork && rowAction
        ? {
            ...rowAction,
            rowAction,
            contextFloorSequence: 0,
            forkableItemIds: bridgeFork.forkableItemIds,
            forkLatest: bridgeFork.forkLatest
          }
        : undefined
    return fork
  }, [bridgeFork])
  // Desktop supplies the parent context even when no response has finished.
  const sideChat: NativeChatSideChat | undefined = bridgeFork
    ? {
        notReadyReason: null,
        opening: bridgeFork.pendingItemId !== null,
        finishedForkItemId: null,
        reportForkPoint: () => {},
        open: async (question) => ({ started: await bridgeFork.sideChat(question) })
      }
    : undefined
  return { fork, sideChat, bridgeFork }
}
export function LocalCodexWorkspace({
  children,
  tabs,
  thread,
  title,
  openThread,
  close,
  explorerMount,
  manage,
  zh,
  loading,
  embedded,
  openFile,
  insert
}: {
  children: ReactNode
  tabs: CodexTabs
  thread: LocalCodexThread
  title: string
  openThread: (id: string) => Promise<LocalCodexThread | undefined>
  close: () => void
  explorerMount: HTMLDivElement | null
  manage?: Manage
  zh: boolean
  loading: boolean
  embedded: boolean
  openFile: (path: string, line?: number) => void
  insert: (path: string, line: number) => void
}) {
  const file = manage ? tabs.file : null
  return (
    <div className="flex h-full min-h-0 min-w-0 w-full flex-col">
      {!embedded && (
        <LocalCodexTabs
          tabs={tabs}
          thread={thread}
          title={title}
          readable={!!manage}
          open={(r) => {
            if (r.id === thread.id) {
              tabs.showChat()
              return
            }
            void openThread(r.id)
              .then((found) => {
                if (!found) {
                  toast.error(zh ? '此会话已不可用' : 'This chat is unavailable')
                }
              })
              .catch(() => toast.error(zh ? '无法打开会话' : 'Could not open this chat'))
          }}
          close={close}
        />
      )}
      {explorerMount &&
        createPortal(
          manage ? (
            <LocalCodexFiles
              id={thread.id}
              manage={manage}
              zh={zh}
              project={thread.project}
              selected={file?.path}
              pick={openFile}
            />
          ) : (
            <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
              {thread.group === 'chats'
                ? zh
                  ? '此聊天未关联项目'
                  : 'No project linked to this chat'
                : !loading
                  ? zh
                    ? '此会话的项目文件不可用'
                    : 'Project files unavailable'
                  : '…'}
            </p>
          ),
          explorerMount
        )}
      {file && manage && (
        <LocalCodexPreview
          key={JSON.stringify([thread.id, file.path, file.line])}
          id={thread.id}
          manage={manage}
          zh={zh}
          file={file}
          open={openFile}
          insert={insert}
        />
      )}
      <div className={file ? 'hidden' : 'flex min-h-0 flex-1'}>{children}</div>
    </div>
  )
}
