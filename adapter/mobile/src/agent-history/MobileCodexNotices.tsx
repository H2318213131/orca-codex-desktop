import { Play } from 'lucide-react-native'
import { ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileNativeChatNoticePill } from '../session/native-chat/transcript/notices/MobileNativeChatNoticePill'
import { useMobileContextSendConfirmation } from '../session/native-chat/composer/commands/use-mobile-context-send-confirmation'
import { summarizeContextUsage } from '../../../src/shared/native-chat/native-chat-context-usage-summary'
import {
  interruptedCodexTurn,
  localCodexUsage
} from '../../../src/shared/ai-vault/local-codex-presentation'
import type { LocalCodexPage } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import type { codexDeliveryLabels } from '../../../src/shared/ai-vault/local-codex-delivery-labels'

type Labels = ReturnType<typeof codexDeliveryLabels>
export function MobileCodexNotices({
  page,
  scope,
  limits,
  status,
  labels,
  disabled,
  onContinue,
  clear,
  compacting
}: {
  page: LocalCodexPage
  scope: string
  limits: Parameters<typeof useMobileContextSendConfirmation>[2]
  status?: keyof Labels
  labels: Labels
  disabled: boolean
  onContinue: () => void
  clear: () => void
  compacting: boolean
}) {
  const t = useMobileTranslation()
  const turn = interruptedCodexTurn(page)
  const usage = localCodexUsage(page.presentation)
  const { ask, dialog } = useMobileContextSendConfirmation(
    JSON.stringify([scope, turn]),
    usage ? summarizeContextUsage(usage) : null,
    limits
  )
  return (
    <>
      {compacting && <ListRow title={t('codexHost.compacting', 'Compacting context…')} />}
      {page.partial && (
        <ListRow title={t('codexHost.partial', 'Some long content or attachments were omitted')} />
      )}
      {status &&
      !['started', 'steered', 'received', 'queued', 'interrupted'].includes(status) &&
      labels[status] ? (
        <ListRow title={labels[status]} onPress={status === 'unknown' ? clear : undefined} />
      ) : null}
      {turn && (
        <ListRow
          title={labels.interrupted}
          accessory={
            page.canContinue && (
              <MobileNativeChatNoticePill
                Icon={Play}
                label={t('common.continue', 'Continue')}
                disabled={disabled || compacting}
                onPress={async () => {
                  if (!ask || (await ask())) {
                    onContinue()
                  }
                }}
              />
            )
          }
        />
      )}
      {dialog}
    </>
  )
}
