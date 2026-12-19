import { useContext, useLayoutEffect, useRef } from 'react'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import { useContextThresholds } from './NativeChatContextWarning'
import { contextSendWarning } from '../../../../../shared/native-chat/settings/native-chat-context-warning'

export function useContextSendConfirmation(
  scope: string,
  usage?: Parameters<typeof contextSendWarning>[0]
) {
  const t = useTranslate()
  const confirm = useContext(ConfirmationDialogContext)
  const warning = contextSendWarning(usage, useContextThresholds())
  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [scope, warning?.turn, warning?.turns])
  if (!warning) {
    return undefined
  }
  return async () => {
    if (!confirm || pending.current) {
      return false
    }
    const request = new AbortController()
    pending.current = request
    try {
      const accepted = await confirm({
        title: t('components.native-chat.contextUsage.confirmTitle', 'Send without compacting?'),
        description: t(
          'components.native-chat.contextUsage.confirmBody',
          '{{percent}}% context left. At least {{turns}} turns have passed since the warning.',
          { percent: warning.percent, turns: warning.turns }
        ),
        confirmLabel: t('components.native-chat.contextUsage.confirmSend', 'Send anyway'),
        initialFocus: 'cancel',
        ignoresOpeningGesture: true,
        signal: request.signal
      })
      return accepted && !request.signal.aborted
    } finally {
      pending.current = null
    }
  }
}
