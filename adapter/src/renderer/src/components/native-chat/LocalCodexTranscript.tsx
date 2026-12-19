import { NativeChatEmptyState } from './host-access/NativeChatEmptyState'
import { useMemo } from 'react'
import { liveCodexMessages } from '../../../../shared/ai-vault/local-codex-stream'
import { NativeChatMessageList } from './NativeChatMessageList'
import type { useLocalCodexHistory } from './use-local-codex-history'
import type { RefObject } from 'react'
import type { NativeChatMessageListHandle } from './messages/actions/use-native-chat-reveal-latest'
import { visibleCodexState } from '../../../../shared/ai-vault/contracts/local-codex-history'
export function LocalCodexTranscript({
  history,
  threadId,
  expanded,
  transcriptRef,
  zh
}: {
  history: ReturnType<typeof useLocalCodexHistory>
  threadId: string
  expanded: boolean
  zh: boolean
  transcriptRef: RefObject<NativeChatMessageListHandle | null>
}) {
  const { page, failed, railOutline, paging, loadEarlier } = history
  const messages = useMemo(() => (page ? liveCodexMessages(page) : []), [page])
  return failed ? (
    <NativeChatEmptyState
      kind="error"
      message={
        zh ? '无法读取会话，请刷新后重试。' : 'Could not read this conversation. Refresh to retry.'
      }
    />
  ) : !page ? (
    <NativeChatEmptyState kind="loading" />
  ) : !messages.length ? (
    <NativeChatEmptyState kind="empty" agent="codex" />
  ) : (
    <NativeChatMessageList
      ref={transcriptRef}
      railOutline={railOutline}
      runtimeContext={null}
      session={{
        agent: 'codex',
        sessionId: threadId,
        status: visibleCodexState(page.activity) === 'working' ? 'working' : 'ready',
        transcriptLifecycle: page.activity.lifecycle,
        readPhase: 'ready',
        messages,
        hasMore: !!page.older,
        loadingEarlier: paging,
        olderHistoryGeneration: 0,
        loadEarlier
      }}
      workingStartedAt={
        page.activity.lifecycle?.state === 'working' ? page.activity.lifecycle.timestamp : null
      }
      isWorking={visibleCodexState(page.activity) === 'working'}
      expandSignal={expanded}
    />
  )
}
