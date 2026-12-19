import { readImages } from './local-codex-composer-images'
import { codexDeliveryLabels } from '../../../../shared/ai-vault/local-codex-delivery-labels'
import { NativeChatInterruptedContinueButton } from './usage/NativeChatInterruptedContinue'
import { useContextSendConfirmation } from './usage/use-context-send-confirmation'
import { dispatchStructuredAgentSessionComposerCommand } from '../../../../shared/agent-session/view/structured-agent-session-composer'
import type { useLocalCodexGoal } from '../../../../shared/ai-vault/use-local-codex-goal'
import { localizeStructuredComposerOutcome } from './composer/submit/structured-composer-command-error-text'
import type { NativeChatComposerImageAttachment } from './attachments/chips/native-chat-image-attachment'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import {
  unhandledCodexCommand,
  unsupportedCommandNotice
} from '../../../../shared/ai-vault/local-codex-commands'
import {
  localCodexOptions,
  interruptedCodexTurn,
  localModelChange,
  withModelSelection,
  localCodexUsage
} from '../../../../shared/ai-vault/local-codex-presentation'
import { useAppStore } from '@/store'
import { toast } from 'sonner'
import { nativeChatShowsPromptSuggestions } from '../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { observeHistory } from '../../../../shared/ai-vault/local-codex-observer'
import { NativeChatComposer } from './composer/NativeChatComposer'
import type { NativeChatComposerHandle } from './composer/native-chat-composer-types'
import type { NativeChatStructuredComposerTransport } from './composer/submit/native-chat-structured-composer-transport'
import type { NativeChatComposerNotice } from './composer/controls/native-chat-composer-notice'
import { nativeChatQueueFollowUps } from '../../../../shared/native-chat/input/composer/native-chat-follow-up-behavior'
import { useIntlLocale } from '@/i18n/use-translate'
import type {
  LocalCodexAction,
  LocalCodexHistoryApi,
  LocalCodexPage,
  LocalCodexSendResult
} from '../../../../shared/ai-vault/contracts/local-codex-history'

type Submission = { id: string; state: LocalCodexSendResult | 'sending' }
const latest = new Map<string, Submission>()
const listeners = new Set<() => void>()
function lastSubmission(key: string) {
  if (!latest.has(key)) {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (
        typeof saved?.id === 'string' &&
        (saved.state === 'queued' || saved.state === 'unknown')
      ) {
        latest.set(key, { id: saved.id, state: saved.state })
      }
    } catch {
      return undefined
    }
  }
  return latest.get(key)
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function remember(key: string, value?: Submission) {
  try {
    if (value && ['sending', 'unknown', 'queued'].includes(value.state)) {
      localStorage.setItem(
        key,
        JSON.stringify({ id: value.id, state: value.state === 'sending' ? 'unknown' : value.state })
      )
    } else {
      localStorage.removeItem(key)
    }
  } catch {
    // The live window still retains the receipt if local storage is unavailable.
  }
  if (value) {
    latest.set(key, value)
  } else {
    latest.delete(key)
  }
  for (const listener of listeners) {
    listener()
  }
}

export function LocalCodexComposer({
  goal,
  newChat,
  threadId,
  compact,
  fork,
  sideChat,
  composerRef,
  setModel,
  updatePage,
  send,
  suggestion,
  page,
  disabled
}: {
  threadId: string
  goal: ReturnType<typeof useLocalCodexGoal>
  newChat?: () => Promise<boolean>
  fork?: NativeChatStructuredComposerTransport['fork']
  sideChat?: NativeChatStructuredComposerTransport['sideChat']
  compact: () => Promise<void>
  composerRef: RefObject<NativeChatComposerHandle | null>
  setModel?: LocalCodexHistoryApi['setModel']
  updatePage: React.Dispatch<React.SetStateAction<LocalCodexPage | undefined>>
  suggestion?: LocalCodexHistoryApi['suggestion']
  send: NonNullable<LocalCodexHistoryApi['send']>
  page?: LocalCodexPage
  disabled: boolean
}) {
  const zh = useIntlLocale().startsWith('zh')
  const scope = `local-codex:${threadId}`
  const queue = useAppStore((s) => nativeChatQueueFollowUps(s.settings))
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const last = useSyncExternalStore(subscribe, () => lastSubmission(scope))
  const delivered = last && page?.deliveries[last.id]
  const state = delivered ?? last?.state
  const [changing, setChanging] = useState(false)
  const [picker, setPicker] =
    useState<NativeChatStructuredComposerTransport['optionPickerRequest']>(null)
  const pending = last?.state === 'sending'
  const uncertain = state === 'unknown'
  const busy = page?.activity.state === 'working'
  const activeTurn = busy ? page?.activity.lifecycle?.turnId : undefined
  const enabled = useAppStore((s) => nativeChatShowsPromptSuggestions(s.settings))
  const turnId =
    enabled && !disabled && !pending && !uncertain && page?.activity.state === 'done'
      ? page.activity.lifecycle?.turnId
      : undefined
  const [hintText, setHintText] = useState<{
    threadId: string
    turnId: string
    text: string
  } | null>(null)
  useEffect(() => {
    setHintText(null)
    if (!turnId || !suggestion) {
      return
    }
    return observeHistory(3500, async (current) => {
      if (document.hidden) {
        return
      }
      const text = await suggestion(threadId, turnId).catch(() => null)
      if (current()) {
        setHintText(text ? { threadId, turnId, text } : null)
      }
    })
  }, [threadId, turnId, suggestion])
  const labels = codexDeliveryLabels(zh, busy, 'desktop')
  const interrupted = interruptedCodexTurn(page)
  const confirmContinue = useContextSendConfirmation(scope, localCodexUsage(page?.presentation))
  async function submit(
    text: string,
    action?: LocalCodexAction,
    attachments: readonly NativeChatComposerImageAttachment[] = []
  ) {
    if (disabled || latest.get(scope)?.state === 'sending' || uncertain) {
      return false
    }
    const id = createNonSecureContextUuid()
    remember(scope, { id, state: 'sending' })
    let images: string[]
    try {
      images = await readImages(attachments, zh)
    } catch (error) {
      remember(scope)
      throw error
    }
    if (!mounted.current) {
      remember(scope)
      return false
    }
    if (text.trim() && action?.mode !== 'queue') {
      const pendingInput = { id, text, at: Date.now() }
      updatePage((old) => (old ? { ...old, pendingInput } : old))
    }
    const result = await send(threadId, id, text, action, images).catch(() => 'unknown' as const)
    updatePage((old) => (old?.pendingInput?.id === id ? { ...old, pendingInput: undefined } : old))
    remember(scope, { id, state: result })
    if (result === 'queued') {
      toast(labels.queued)
    }
    return result === 'queued' || result === 'started' || result === 'steered'
  }
  const notices: NativeChatComposerNotice[] = []
  if (error) {
    notices.push({ key: 'error', kind: 'error', text: error, onDismiss: () => setError(null) })
  }
  if (state && ['offline', 'invalid', 'unavailable', 'unknown', 'failed'].includes(state)) {
    notices.push({
      key: state,
      kind: 'host',
      tone: 'warning',
      text: labels[state],
      ...(uncertain
        ? {
            action: {
              label: zh ? '已核对，允许再次发送' : 'Checked Desktop, allow another send',
              onClick: () => remember(scope)
            }
          }
        : { onDismiss: () => remember(scope) })
    })
  }
  const facts = page?.presentation
  const editable = !!setModel && !disabled
  const options = useMemo(
    () => localCodexOptions(editable ? facts : { ...facts, models: undefined }),
    [editable, facts]
  )
  const optionsSurface = useMemo<NativeChatStructuredComposerTransport['optionsSurface']>(
    () => ({
      getSnapshot: () => options,
      admits: (option, value) => editable && !!localModelChange(threadId, facts, option, value),
      setOption: async (option, value) => {
        const change = localModelChange(threadId, facts, option, value)
        if (!change || !setModel || !editable) {
          return { snapshot: options }
        }
        setChanging(true)
        try {
          const selected = await setModel(change).catch(() => null)
          if (!selected) {
            throw new Error(
              zh
                ? '未能确认切换，请核对最新设置后重试。'
                : 'Could not confirm the change. Check the latest settings and retry.'
            )
          }
          updatePage((old) =>
            old ? { ...old, presentation: withModelSelection(old.presentation, selected) } : old
          )
          toast(zh ? '已更新当前会话的下一轮设置' : 'Updated the next turn in this chat')
          return { snapshot: localCodexOptions(withModelSelection(facts, selected)) }
        } finally {
          setChanging(false)
        }
      },
      invokeAction: async () => ({ snapshot: options }),
      subscribe: () => () => {}
    }),
    [options, editable, facts, threadId, setModel, updatePage, zh]
  )
  const transport: NativeChatStructuredComposerTransport = {
    runtime: 'local',
    sessionId: threadId,
    runtimeEnvironmentId: null,
    capturePresentation: () => () => mounted.current,
    optionsSurface,
    optionSnapshot: options,
    contextUsage: localCodexUsage(page?.presentation),
    sessionCommands: [],
    conversationCommands: newChat ? ['clear', 'compact'] : ['compact'],
    optionPickerRequest: picker,
    threadGoal: goal
      ? {
          setObjective: async (objective) =>
            (await goal.change({ kind: 'set', objective })) ? 'accepted' : 'refused'
        }
      : undefined,
    fork,
    sideChat: sideChat && {
      ...sideChat,
      draftScopeKey: scope,
      open: async (question) => {
        if (question && confirmContinue && !(await confirmContinue())) {
          return { started: false }
        }
        return mounted.current ? sideChat.open(question) : { started: false }
      }
    },
    acceptsImages: true,
    attachmentStagingScope: scope,
    dispatchCommand: (text, onSent) =>
      dispatchStructuredAgentSessionComposerCommand(
        text,
        {
          agent: 'codex',
          snapshot: options,
          sessionCommands: [],
          conversationCommands: newChat ? ['clear', 'compact'] : ['compact'],
          changeThreadGoal: goal?.change,
          invokeAction: async (id) => {
            setPicker({ id, consume: () => setPicker(null) })
            return true
          },
          setOption: async (id, value) => {
            if (!optionsSurface.admits?.(id, value)) {
              return false
            }
            await optionsSurface.setOption(id, value)
            return true
          },
          runConversationCommand: async (command) => {
            if (command === 'clear') {
              return { accepted: !!(await newChat?.()), error: null }
            }
            await compact()
            return { accepted: true, error: null }
          }
        },
        onSent
      ).then(localizeStructuredComposerOutcome),
    onError: setError,
    sendOut: pending || changing,
    sendBlockedReason: uncertain ? labels.unknown : undefined,
    sendFollowUp: activeTurn
      ? { action: queue ? 'queue' : 'steer', offersChoice: true }
      : undefined,
    promptSuggestion:
      hintText?.threadId === threadId && hintText.turnId === turnId
        ? { id: hintText.turnId, text: hintText.text }
        : null,
    send: async (text, attachments, request) => {
      const unsupported = unhandledCodexCommand(text)
      if (unsupported) {
        throw new Error(unsupportedCommandNotice(unsupported, zh))
      }
      if (request?.prepareAttachments || request?.skills?.length) {
        throw new Error(
          zh
            ? '请在 Codex 桌面端使用技能或远程附件。'
            : 'Use Codex Desktop for skills or remote attachments.'
        )
      }
      const enqueue = request?.alternate ? !queue : queue
      return submit(
        text,
        activeTurn
          ? enqueue
            ? { mode: 'queue' }
            : { mode: 'steer', turnId: activeTurn }
          : undefined,
        attachments
      )
    }
  }
  return (
    <>
      {interrupted && (
        <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
          {labels.interrupted}
          {page?.canContinue && (
            <NativeChatInterruptedContinueButton
              disabled={disabled || pending || changing || uncertain}
              explanation={
                zh
                  ? '在原会话继续，不发送草稿。'
                  : 'Continue in this chat without sending the draft.'
              }
              onContinue={async () => {
                if (!confirmContinue || (await confirmContinue())) {
                  await submit('', { mode: 'continue', turnId: interrupted })
                }
              }}
            />
          )}
        </div>
      )}
      <NativeChatComposer
        ref={composerRef}
        terminalTabId={`local-history-${threadId}`}
        paneKey={scope}
        draftScopeKey={scope}
        targetPtyId={null}
        agent="codex"
        canSend={!disabled && !changing}
        isWorking={!!activeTurn}
        isStopping={state === 'stopping' || pending}
        onStop={
          activeTurn && !uncertain
            ? () => {
                void submit('', { mode: 'interrupt', turnId: activeTurn })
              }
            : undefined
        }
        structuredTransport={transport}
        notices={notices}
        recallSource={{ messages: page?.messages ?? [], withoutImageMarkers: true }}
      />
    </>
  )
}
