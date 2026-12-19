import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ConfirmModal } from '../../../../components/sheets/ConfirmModal'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import type { NativeChatContextUsageSummary } from '../../../../../../src/shared/native-chat/native-chat-context-usage-summary'
import {
  contextSendWarning,
  DEFAULT_CONTEXT_THRESHOLDS
} from '../../../../../../src/shared/native-chat/settings/native-chat-context-warning'

export function useMobileContextSendConfirmation(
  scope: string,
  usage: NativeChatContextUsageSummary | null,
  limits = DEFAULT_CONTEXT_THRESHOLDS
) {
  const t = useMobileTranslation()
  const warning = contextSendWarning(usage, limits)
  const answer = useRef<((accepted: boolean) => void) | null>(null)
  const [open, setOpen] = useState(false)
  const settle = useCallback((accepted: boolean) => {
    answer.current?.(accepted)
    answer.current = null
    setOpen(false)
  }, [])
  useLayoutEffect(() => () => settle(false), [scope, warning?.turn, warning?.turns, settle])
  const ask = () =>
    new Promise<boolean>((resolve) => {
      if (answer.current) {
        resolve(false)
        return
      }
      answer.current = resolve
      setOpen(true)
    })
  return {
    ask: warning ? ask : undefined,
    dialog:
      open && warning ? (
        <ConfirmModal
          visible
          title={t('chat.contextUsage.confirmTitle', 'Send without compacting?')}
          message={t(
            'chat.contextUsage.confirmBody',
            '{{percent}}% context left. At least {{turns}} turns have passed since the warning.',
            { percent: warning.percent, turns: warning.turns }
          )}
          confirmLabel={t('chat.contextUsage.confirmSend', 'Send anyway')}
          onConfirm={() => settle(true)}
          onCancel={() => settle(false)}
        />
      ) : null
  }
}
