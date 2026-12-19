import type { QueueTarget } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { useId, useState, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { useIntlLocale } from '@/i18n/use-translate'
import {
  type Interaction,
  questionNotice,
  type QuestionApi
} from '../../../../shared/ai-vault/contracts/local-codex-questions'
import {
  questionView,
  promotionNotice
} from '../../../../shared/ai-vault/local-codex-question-view'
import type { LocalCodexHistoryApi } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { toast } from 'sonner'
import { NativeChatQuestionCard } from './prompts/NativeChatQuestionCard'
import { NativeChatApprovalCard } from './prompts/NativeChatApprovalCard'
import { NativeChatPromptStrip } from './prompts/NativeChatPromptCollapse'
import { NativeChatQueueHeader } from './queue/NativeChatQueueHeader'
import { NativeChatQueuedMessageCard } from './queue/NativeChatQueuedMessageCard'

type QueueAction = (row: QueueTarget, remove: boolean) => void
export function LocalCodexQuestion({
  api,
  send,
  idleQueue,
  onQueue,
  id,
  enabled,
  children
}: {
  api?: QuestionApi
  idleQueue?: Interaction['queue']
  onQueue?: QueueAction
  send: NonNullable<LocalCodexHistoryApi['send']>
  id: string
  enabled: boolean
  children: ReactNode
}) {
  if (!api || (!enabled && !idleQueue?.length)) {
    return <>{children}</>
  }
  return (
    <Card enabled={enabled} idleQueue={idleQueue} api={api} id={id} send={send} onQueue={onQueue}>
      {children}
    </Card>
  )
}
function Card({
  enabled,
  api,
  id,
  children,
  idleQueue,
  onQueue,
  send
}: {
  enabled: boolean
  api: QuestionApi
  id: string
  children: ReactNode
  idleQueue?: Interaction['queue']
  onQueue?: QueueAction
  send: NonNullable<LocalCodexHistoryApi['send']>
}) {
  const model = useMemo(() => questionView(api, id, enabled), [api, id, enabled])
  const {
    card,
    queue: liveQueue,
    collapsed,
    busy,
    status,
    promoting
  } = useSyncExternalStore(model.subscribe, model.snapshot)
  const zh = useIntlLocale().startsWith('zh')
  const queue = idleQueue ?? liveQueue
  const notice = questionNotice(status, zh)
  const listId = useId()
  const [open, setOpen] = useState(true)
  if (!card) {
    return (
      <>
        {queue.length > 0 && (
          <div data-native-chat-queue="" className="shrink-0 bg-chat-pane px-3 pt-2 sm:px-4">
            <div className="mx-auto w-full max-w-(--chat-content-max-width) rounded-lg border border-border bg-muted/50 text-xs text-muted-foreground shadow-xs">
              <NativeChatQueueHeader
                foldRef={null}
                count={queue.length}
                attentionCaption={null}
                pause={null}
                queuePending={null}
                clearCapable={false}
                expanded={open}
                listId={listId}
                onToggle={() => setOpen((v) => !v)}
                onClearAll={() => {}}
                onResume={() => {}}
              />
              <ul id={listId} hidden={!open} className="max-h-36 overflow-y-auto scrollbar-sleek">
                {queue.map((row, position) => (
                  <NativeChatQueuedMessageCard
                    key={row.messageId}
                    card={{
                      ...row,
                      position,
                      state: 'waiting',
                      hold: 'turn',
                      notEditable: row.editable ? undefined : true
                    }}
                    onEdit={onQueue && row.editable ? () => onQueue(row, false) : undefined}
                    onDelete={onQueue && row.revision ? () => onQueue(row, true) : undefined}
                    chatWorktreeId={null}
                    showsSteerShortcut={false}
                    steerCopy={
                      zh ? { label: '引导', hint: '将这条排队消息发送到当前回合' } : undefined
                    }
                    agentWorking
                    pending={promoting === row.messageId ? 'send' : null}
                    steerHeld={!model.canPromote(row)}
                    onSteer={
                      row.turnId && row.revision
                        ? () => {
                            void model
                              .promote(row, send)
                              .then((result) => toast(promotionNotice(result, zh)))
                          }
                        : undefined
                    }
                  />
                ))}
              </ul>
            </div>
          </div>
        )}
        {children}
      </>
    )
  }
  const prompt = { questions: card.questions }
  return (
    <>
      {collapsed && (
        <NativeChatPromptStrip
          card={
            card.approval
              ? { kind: 'approval', approval: card.approval }
              : { kind: 'question', prompt }
          }
          onExpand={() => model.collapse(false)}
        />
      )}
      <div hidden={collapsed} className="min-h-0 shrink overflow-y-auto scrollbar-sleek">
        {notice && (
          <p
            role="status"
            className="mx-auto max-w-(--chat-content-max-width) px-4 py-1 text-xs text-muted-foreground"
          >
            {notice}
          </p>
        )}
        {card.approval ? (
          <NativeChatApprovalCard
            key={card.key}
            approval={card.approval}
            isSubmitting={busy || status === 'submitted' || status === 'unknown'}
            onChoose={(send) =>
              void model.answer(card.key, [
                { indices: [card.approval!.options.findIndex((o) => o.send === send)] }
              ])
            }
            onCollapse={() => model.collapse(true)}
          />
        ) : (
          <NativeChatQuestionCard
            key={card.key}
            memoryKey={`local-codex:${card.key}`}
            prompt={prompt}
            allowOther={card.questions.map((q) => q.allowOther)}
            isSubmitting={busy || status === 'submitted' || status === 'unknown'}
            onCollapse={() => model.collapse(true)}
            onAnswer={(answers) => void model.answer(card.key, answers)}
          />
        )}
      </div>
      {collapsed && children}
    </>
  )
}
