import { useContextSendConfirmation } from '../../usage/use-context-send-confirmation'
import { readNativeChatComposerDraft } from '../../drafts/native-chat-composer-draft-store'
import {
  useNativeChatStructuredComposerSend,
  type UseNativeChatStructuredComposerSendArgs,
  type NativeChatStructuredComposerSend
} from './use-native-chat-structured-composer-send'

export function contextCheckedComposerSend(
  args: Pick<UseNativeChatStructuredComposerSendArgs, 'draftScopeKey' | 'structuredTransport'>,
  send: NativeChatStructuredComposerSend,
  confirm?: () => Promise<boolean>
): NativeChatStructuredComposerSend {
  if (!confirm) {
    return send
  }
  return async (text, attachments, intent) => {
    if (text.trim().toLowerCase() !== '/compact') {
      const draft = readNativeChatComposerDraft(args.draftScopeKey)
      const current = args.structuredTransport?.capturePresentation()
      if (
        !(await confirm()) ||
        !current?.() ||
        draft !== readNativeChatComposerDraft(args.draftScopeKey)
      ) {
        return false
      }
    }
    return send(text, attachments, intent)
  }
}

export function useContextCheckedComposerSend(args: UseNativeChatStructuredComposerSendArgs) {
  const send = useNativeChatStructuredComposerSend(args)
  const confirm = useContextSendConfirmation(
    args.draftScopeKey,
    args.structuredTransport?.contextUsage
  )
  return contextCheckedComposerSend(args, send, confirm)
}
