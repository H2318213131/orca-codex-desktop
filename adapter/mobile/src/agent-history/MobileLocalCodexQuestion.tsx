import type { QueueTarget } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { View, ScrollView } from 'react-native'
import { MobileNativeChatQueueFrame } from '../session/native-chat/input/queued-messages/MobileNativeChatQueueFrame'
import { MobileQueuedCardHeader } from '../session/native-chat/input/queued-messages/MobileQueuedCardHeader'
import { MobileQueuedCardText } from '../session/native-chat/input/queued-messages/MobileQueuedCardText'
import { spacing } from '../theme/mobile-theme'
import {
  type Interaction,
  interactionSchema,
  questionAnswerStatus,
  questionNotice,
  type QuestionApi
} from '../../../src/shared/ai-vault/contracts/local-codex-questions'
import { LOCAL_CODEX_MOBILE_SEND } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  questionView,
  promotionNotice
} from '../../../src/shared/ai-vault/local-codex-question-view'
import { sendToDesktop } from './mobile-local-codex'
import { MobilePendingButton } from '../components/controls/MobilePendingButton'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { MoreHorizontal, CornerDownRight } from 'lucide-react-native'
import { useHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import { ListRow } from '../components/list/ListGroup'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import { PromptCardSlot } from '../session/native-chat/input/prompts/MobileNativeChatPromptCard'
import { MobileNativeChatAsk } from '../session/native-chat/input/prompts/MobileNativeChatAsk'
import { MobileNativeChatPermission } from '../session/native-chat/input/prompts/MobileNativeChatPermission'
import { MobileQuestionAnswerBox } from '../session/native-chat/input/prompts/MobileQuestionAnswerBox'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { defineRpcOperation, runRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const current = defineRpcOperation({
  name: 'aiVault.local-codex-question',
  method: 'aiVault.localCodexQuestion',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-question', interactionSchema)
})
const answer = defineRpcOperation({
  name: 'aiVault.local-codex-answer',
  method: 'aiVault.localCodexAnswer',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-answer', questionAnswerStatus)
})
function remote(client: RpcClient): QuestionApi {
  return {
    current: (id) => runRpcOperation(client, current, { id }),
    answer: (input) =>
      runRpcOperation(client, answer, input, { failWhenDisconnected: true, timeoutMs: 45000 })
  }
}
export function MobileLocalCodexQuestion({
  client,
  id,
  enabled,
  answering,
  idleQueue,
  onQueue,
  notify,
  children
}: {
  client: RpcClient
  id: string
  onQueue: (row: QueueTarget, remove: boolean) => void
  idleQueue?: Interaction['queue']
  enabled: boolean
  answering: boolean
  notify: (message: string) => void
  children: ReactNode
}) {
  const model = useMemo(() => questionView(remote(client), id, enabled), [client, id, enabled])
  const {
    card,
    queue: liveQueue,
    collapsed,
    busy,
    status,
    promoting
  } = useSyncExternalStore(model.subscribe, model.snapshot)
  const zh = useMobileUiLocale().startsWith('zh')
  const colors = useMobileColors()
  const canSend = useHostProtocolGates().hostCapabilities.includes(LOCAL_CODEX_MOBILE_SEND)
  const [open, setOpen] = useState(true)
  const [expanded, expand] = useState<string>()
  const queue = idleQueue ?? liveQueue
  const [target, setTarget] = useState<(typeof queue)[number]>()
  if (!card) {
    return (
      <>
        <ActionSheetModal
          visible={!!target}
          title={zh ? '排队消息' : 'Queued message'}
          actions={
            target
              ? [
                  ...(target.editable
                    ? [
                        {
                          label: zh ? '编辑' : 'Edit',
                          closeBeforePress: true,
                          onPress: () => onQueue(target, false)
                        }
                      ]
                    : []),
                  {
                    label: zh ? '删除' : 'Delete',
                    destructive: true,
                    closeBeforePress: true,
                    onPress: () => onQueue(target, true)
                  }
                ]
              : []
          }
          onClose={() => setTarget(undefined)}
        />
        {queue.length > 0 && (
          <MobileNativeChatQueueFrame editing={false}>
            <MobileNativeChatQueueFrame box editing={false}>
              <MobileQueuedCardHeader
                count={queue.length}
                paused={false}
                open={open}
                foldable
                attention={false}
                actions={null}
                onToggle={() => setOpen((v) => !v)}
              />
              {open && (
                <ScrollView style={{ maxHeight: 160 }}>
                  {queue.map((row) => (
                    <View
                      key={row.messageId}
                      style={{
                        padding: spacing.md,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: spacing.sm
                      }}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <MobileQueuedCardText
                          text={row.text}
                          lines={2}
                          expanded={expanded === row.messageId}
                          onToggle={() =>
                            expand(expanded === row.messageId ? undefined : row.messageId)
                          }
                        />
                      </View>
                      {canSend && row.revision && (
                        <MobilePendingButton
                          label={zh ? '更多' : 'More'}
                          icon={<MoreHorizontal size={16} color={colors.textPrimary} />}
                          spinnerColor={colors.textPrimary}
                          labelStyle={{ color: colors.textPrimary }}
                          style={{
                            minHeight: 44,
                            paddingHorizontal: spacing.sm,
                            alignItems: 'center'
                          }}
                          onPress={() => setTarget(row)}
                        />
                      )}
                      {canSend && row.turnId && row.revision && (
                        <MobilePendingButton
                          style={{
                            minHeight: 44,
                            paddingHorizontal: spacing.sm,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: spacing.xs
                          }}
                          label={zh ? '引导' : 'Steer'}
                          icon={<CornerDownRight size={16} color={colors.textPrimary} />}
                          spinnerColor={colors.textPrimary}
                          labelStyle={{ color: colors.textPrimary }}
                          pending={promoting === row.messageId}
                          disabled={!model.canPromote(row)}
                          onPress={() => {
                            void model
                              .promote(row, (thread, request, text, action) =>
                                sendToDesktop(client, thread, request, text, action)
                              )
                              .then((result) => notify(promotionNotice(result, zh)))
                          }}
                        />
                      )}
                    </View>
                  ))}
                </ScrollView>
              )}
            </MobileNativeChatQueueFrame>
          </MobileNativeChatQueueFrame>
        )}
        {children}
      </>
    )
  }
  return (
    <>
      {collapsed && (
        <ListRow
          title={card.questions[0]!.question}
          navigates
          onPress={() => model.collapse(false)}
        />
      )}
      <PromptCardSlot collapsed={collapsed} answering={answering}>
        {card.approval ? (
          <MobileNativeChatPermission
            key={card.key}
            permission={card.approval}
            notice={questionNotice(status, zh)}
            onCollapse={() => model.collapse(true)}
            onRespond={(send) =>
              canSend
                ? model.answer(card.key, [
                    { indices: [card.approval!.options.findIndex((o) => o.send === send)] }
                  ])
                : Promise.resolve(false)
            }
          />
        ) : (
          <MobileNativeChatAsk
            answerBox={MobileQuestionAnswerBox}
            key={card.key}
            prompt={{ questions: card.questions }}
            autoFocus={false}
            allowOther={card.questions.map((q) => q.allowOther)}
            answerPending={!canSend || busy || status === 'submitted' || status === 'unknown'}
            notice={
              canSend ? questionNotice(status, zh) : zh ? '请在电脑端回答' : 'Answer on desktop'
            }
            onCollapse={() => model.collapse(true)}
            onAnswer={(answers) =>
              canSend ? model.answer(card.key, answers) : Promise.resolve(false)
            }
          />
        )}
      </PromptCardSlot>
      {collapsed && children}
    </>
  )
}
