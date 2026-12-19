import { codexDeliveryLabels } from '../../../src/shared/ai-vault/local-codex-delivery-labels'
import { useLocalCodexOptions } from './use-local-codex-options'
import { liveCodexMessages } from '../../../src/shared/ai-vault/local-codex-stream'
import {
  unhandledCodexCommand,
  unsupportedCommandNotice
} from '../../../src/shared/ai-vault/local-codex-commands'
import type { MobileSessionItemPresentation } from '../session/mobile-session-item-target'
import type { StartChat } from '../../../src/shared/ai-vault/local-codex-draft'
import { MobileLocalCodexSuggestion } from './MobileLocalCodexSuggestion'
import type { QueueTarget } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import type { MobileNativeChatMicProps } from '../session/native-chat/composer/dictation/MobileNativeChatComposerMic'
import { useMobileNativeChatImageUpload } from '../session/native-chat/composer/attachments/use-mobile-native-chat-image-upload'
import {
  addMobileNativeChatDraftImages,
  removeMobileNativeChatDraftImages,
  useMobileNativeChatDraftInputs,
  readMobileNativeChatDraftInputs
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'
import { useState, useMemo } from 'react'
import {
  interruptedCodexTurn,
  localCodexUsage
} from '../../../src/shared/ai-vault/local-codex-presentation'
import { summarizeContextUsage } from '../../../src/shared/native-chat/native-chat-context-usage-summary'
import { useMobileNativeChatQueueFollowUps } from '../session/native-chat/preferences/use-mobile-native-chat-queue-follow-ups'
import { LOCAL_CODEX_MOBILE_SEND } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { useHostProtocolGates } from '../components/host-connection/host-protocol-gates-context'
import type {
  LocalCodexPage,
  LocalCodexSendResult
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { MobileCodexNotices } from './MobileCodexNotices'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { MobileNativeChatView } from '../session/native-chat/MobileNativeChatView'
import { foldMobileNativeChatMessages } from '../session/native-chat/transcript/projection/mobile-native-chat-render-data'
import { MobileLocalCodexQuestion } from './MobileLocalCodexQuestion'
import {
  editMobileNativeChatDraft,
  readMobileNativeChatDraftEditGeneration
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop, sendToDesktop } from './mobile-local-codex'
import { useLocalCodexGoal } from '../../../src/shared/ai-vault/use-local-codex-goal'
import {
  dispatchStructuredAgentSessionComposerCommand,
  isStructuredAgentSessionHostCommand
} from '../../../src/shared/agent-session/view/structured-agent-session-composer'

const attempts = new Map<string, { request: string; state: LocalCodexSendResult | 'sending' }>()
import { useMobileContextThresholds } from '../session/native-chat/preferences/mobile-context-thresholds'
import { parseNativeChatSideChatDraft } from '../../../src/shared/native-chat/input/commands/native-chat-side-chat-command'

export function MobileLocalCodexComposer({
  sideChat,
  newChat,
  openPicker,
  hostId,
  onOpenFile,
  onAttachFiles,
  itemNavigation,
  startChat,
  compact,
  compacting,
  onQueue,
  modelRequest,
  updatePage,
  mic,
  keyboardInset,
  notify,
  client,
  id,
  scope,
  page,
  archived,
  olderPages,
  earlier
}: MobileSessionItemPresentation & {
  sideChat?: (question: string) => Promise<boolean>
  onAttachFiles?: () => void
  onOpenFile: (path: string) => void
  hostId: string
  newChat?: () => void
  openPicker: (id: string) => void
  client: RpcClient
  startChat?: StartChat
  compact: () => Promise<boolean>
  compacting: boolean
  onQueue: (row: QueueTarget, remove: boolean) => void
  modelRequest: { id: string; sequence: number } | null
  updatePage: React.Dispatch<React.SetStateAction<LocalCodexPage | undefined>>
  mic: MobileNativeChatMicProps
  keyboardInset: number
  notify: (message: string) => void
  id: string
  scope: string
  page: LocalCodexPage
  archived: boolean
  olderPages: 'idle' | 'loading' | 'failed'
  earlier: () => void
}) {
  const contextPreference = useMobileContextThresholds(hostId, client, !!page.presentation?.tokens)
  const { presentation, activity } = page
  const compactAction = { run: compact, compacting, compacted: activity.compacted }
  const messages = useMemo(() => liveCodexMessages(page), [page])
  const deliveries: Partial<LocalCodexPage['deliveries']> = page.deliveries
  const activeTurn = activity.state === 'working' ? activity.lifecycle?.turnId : undefined
  const folded = useMemo(() => foldMobileNativeChatMessages(messages, 'codex'), [messages])
  const zh = useMobileUiLocale().startsWith('zh')
  const usage = localCodexUsage(presentation)
  const canSend =
    useHostProtocolGates().hostCapabilities.includes(LOCAL_CODEX_MOBILE_SEND) && !archived
  const goal = useLocalCodexGoal(
    id,
    page,
    canSend ? (action) => manageDesktop(client, action) : undefined,
    updatePage,
    notify,
    zh
  )
  const { options, modelNotice, commands, pendingId } = useLocalCodexOptions({
    startChat,
    page,
    canSend,
    id,
    client,
    notify,
    zh,
    updatePage,
    modelRequest,
    newChat
  })
  const { images, pending } = useMobileNativeChatDraftInputs(scope)
  const upload = useMobileNativeChatImageUpload({
    client,
    activeHandleRef: { current: null },
    getActiveWorktreeConnectionId: async () => null,
    connState: client.getState(),
    scopeKey: scope,
    structuredNativeChat: true,
    showToast: notify,
    onImagesUploaded: addMobileNativeChatDraftImages
  })
  const [, refresh] = useState(0)
  const [echo, setEcho] = useState<{ id: string; text: string; sentAt: number }>()
  const queue = useMobileNativeChatQueueFollowUps(
    client,
    client.getState() === 'connected',
    id,
    null,
    !!activeTurn
  )
  const attempt = attempts.get(scope)
  const status = attempt && (deliveries[attempt.request] ?? attempt.state)
  const uncertain = status === 'unknown'
  const labels = codexDeliveryLabels(zh, !!activeTurn, 'mobile')
  async function submit(text: string, control?: 'interrupt' | 'continue', alternate = false) {
    if (!canSend) {
      return false
    }
    const inputs = readMobileNativeChatDraftInputs(scope)
    const turnId = control === 'continue' ? interruptedCodexTurn(page) : activeTurn
    if (control ? !turnId || !!startChat : inputs.pending) {
      return false
    }
    const attached = control ? [] : inputs.images
    const last = attempts.get(scope)
    if (
      last &&
      !deliveries[last.request] &&
      (last.state === 'sending' || last.state === 'unknown')
    ) {
      return false
    }
    const request = randomV4Uuid()
    const edit = readMobileNativeChatDraftEditGeneration(scope)
    attempts.set(scope, { request, state: 'sending' })
    if (!control && text.trim() && (!activeTurn || !(alternate ? !queue : queue))) {
      setEcho({ id: request, text, sentAt: Date.now() })
    }
    refresh((n) => n + 1)
    const state = await (
      startChat
        ? startChat(
            request,
            text,
            attached.map((image) => image.path)
          )
        : sendToDesktop(
            client,
            id,
            request,
            text,
            control && turnId
              ? { mode: control, turnId }
              : activeTurn
                ? (alternate ? !queue : queue)
                  ? { mode: 'queue' }
                  : { mode: 'steer', turnId: activeTurn }
                : undefined,
            attached.map((image) => image.path)
          )
    ).catch(() => 'unknown' as const)
    attempts.set(scope, { request, state })
    setEcho(undefined)
    const sent = state === 'queued' || state === 'started' || state === 'steered'
    if (state === 'queued') {
      notify(labels.queued)
    }
    if (!control && sent && readMobileNativeChatDraftEditGeneration(scope) === edit) {
      editMobileNativeChatDraft(scope, (old) => (old === text ? '' : old))
    }
    if (sent && attached.length) {
      removeMobileNativeChatDraftImages(
        scope,
        attached.map((image) => image.id)
      )
    }
    refresh((n) => n + 1)
    return sent
  }

  return (
    <MobileNativeChatView
      {...mic}
      onOpenFile={onOpenFile}
      itemNavigation={itemNavigation}
      keyboardInset={keyboardInset}
      sessionOptions={
        options.snapshot.length
          ? {
              controller: { ...options, compactAction, modelPicker: { notice: modelNotice } },
              isWorking: !!activeTurn
            }
          : null
      }
      structuredActivityUi
      structuredComposer={{
        onCommandNotice: notify,
        onAttachFiles,
        catalog: { reported: [], conversationCommands: commands, sideChat: !!sideChat },
        threadGoal: goal,
        files: [],
        onRemoveFile: () => {},
        onSlashMenuOpen: () => {}
      }}
      agent="codex"
      sessionLive
      agentWorking={activity.lifecycle?.state === 'working'}
      workingStartedAt={activity.lifecycle?.timestamp}
      messages={messages}
      folded={folded}
      status="ready"
      streaming={null}
      pending={echo && !deliveries[echo.id] ? [echo] : []}
      sessionId={id}
      hasMore={!!page.older}
      olderPages={olderPages}
      onLoadEarlier={earlier}
      wrapInput={(input) =>
        archived ? null : (
          <MobileLocalCodexQuestion
            answering={keyboardInset > 0}
            notify={notify}
            client={client}
            id={id}
            idleQueue={page.idleQueue}
            enabled={
              !!page.hasQuestions ||
              activity.lifecycle?.state === 'working' ||
              activity.state === 'waiting' ||
              activity.state === 'permission'
            }
            onQueue={onQueue}
          >
            <MobileCodexNotices
              page={page}
              compacting={!!compacting}
              scope={scope}
              limits={contextPreference?.limits}
              status={status}
              labels={labels}
              disabled={!canSend || uncertain || status === 'sending' || !!pendingId}
              onContinue={() => void submit('', 'continue')}
              clear={() => {
                attempts.delete(scope)
                refresh((n) => n + 1)
              }}
            />

            {canSend &&
              !compacting &&
              !page.hasQuestions &&
              !page.idleQueue?.length &&
              !images.length &&
              !pending &&
              !mic.micActive &&
              !mic.micProcessing &&
              !uncertain &&
              status !== 'sending' &&
              activity.state === 'done' &&
              activity.lifecycle?.turnId && (
                <MobileLocalCodexSuggestion
                  key={activity.lifecycle.turnId}
                  client={client}
                  id={id}
                  turnId={activity.lifecycle.turnId}
                  scope={scope}
                />
              )}
            {input}
          </MobileLocalCodexQuestion>
        )
      }
      onAttachImage={canSend ? () => void upload.attachImage('library') : undefined}
      onPasteImages={canSend ? (paste) => void upload.attachImage(paste) : undefined}
      attachments={[...images]}
      onRemoveAttachment={(id) => removeMobileNativeChatDraftImages(scope, [id])}
      isAttaching={upload.isAttaching || !!pending}
      contextPreference={contextPreference}
      contextUsage={usage ? summarizeContextUsage(usage) : null}
      draftKey={scope}
      composerScopeKey={scope}
      sendSurfaceId={scope}
      getSendCompletionGeneration={() => 0}
      getComposerEditGeneration={() => readMobileNativeChatDraftEditGeneration(scope)}
      onComposerTextChange={(value) => editMobileNativeChatDraft(scope, value)}
      onSend={async (text, intent) => {
        const side = !intent?.goal && sideChat && parseNativeChatSideChatDraft(text)
        if (
          !side &&
          !intent?.goal &&
          !isStructuredAgentSessionHostCommand(text, !!goal, 'codex', options.snapshot)
        ) {
          const unsupported = unhandledCodexCommand(text)
          if (unsupported) {
            notify(unsupportedCommandNotice(unsupported, zh))
            return false
          }
          return submit(text, undefined, !!intent?.alternate)
        }
        if (
          !canSend ||
          intent?.queued ||
          images.length ||
          readMobileNativeChatDraftInputs(scope).pending
        ) {
          notify(
            zh ? '请单独使用会话命令。' : 'Use chat commands without attachments or queued edits.'
          )
          return false
        }
        const edit = readMobileNativeChatDraftEditGeneration(scope)
        const outcome =
          side && sideChat
            ? { accepted: await sideChat(side.question), error: null }
            : await dispatchStructuredAgentSessionComposerCommand(
                intent?.goal ? '/goal ' + text : text,
                {
                  agent: 'codex',
                  snapshot: options.snapshot,
                  sessionCommands: [],
                  conversationCommands: commands,
                  setOption: options.setOption,
                  invokeAction: async (id) => {
                    openPicker(id)
                    return true
                  },
                  changeThreadGoal: goal?.change,
                  runConversationCommand: async (command) => {
                    if (command === 'compact') {
                      return { accepted: await compact(), error: null }
                    }
                    newChat?.()
                    return { accepted: !!newChat, error: null }
                  }
                }
              )
        if (outcome.error) {
          notify(outcome.error)
        }
        const ok = outcome.accepted
        if (ok && !intent?.queued && readMobileNativeChatDraftEditGeneration(scope) === edit) {
          editMobileNativeChatDraft(scope, (old) => (old.trim() === text.trim() ? '' : old))
        }
        return ok
      }}
      sendFollowUp={
        canSend && activeTurn ? { action: queue ? 'queue' : 'steer', offersChoice: true } : null
      }
      canStop={
        !!(canSend && activeTurn && !uncertain && status !== 'sending' && status !== 'stopping')
      }
      onStop={() => {
        void submit('', 'interrupt')
      }}
      sendDisabled={!canSend || !!pendingId || uncertain || status === 'sending'}
    />
  )
}
