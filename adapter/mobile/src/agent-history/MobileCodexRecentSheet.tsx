import { Clock, List } from 'lucide-react-native'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import {
  defaultRecentRange,
  recentRangeLabel,
  recentRanges,
  type RecentRange
} from '../../../src/shared/ai-vault/local-codex-recent'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop } from './mobile-local-codex'

export function MobileCodexRecentSheet({
  client,
  range = defaultRecentRange,
  close,
  saved,
  notify
}: {
  client: RpcClient
  range?: RecentRange
  close: () => void
  saved: (range: RecentRange) => void
  notify: (message: string) => void
}) {
  const t = useMobileTranslation()
  const zh = useMobileUiLocale().startsWith('zh')
  async function choose(value: RecentRange) {
    const result = await manageDesktop(client, { kind: 'recentRange', range: value }).catch(
      () => null
    )
    if (result?.status === 'ok') {
      saved(value)
    } else {
      notify(t('codexHost.failed', 'Could not change view'))
    }
  }
  return (
    <ActionSheetModal
      visible
      title={t('hostScreen.workspaceOptionControls.recent', 'Recent')}
      onClose={close}
      actions={recentRanges.map((value) => {
        const byTime = /[hd]$/.test(value)
        return {
          label: recentRangeLabel(value, zh),
          id: value,
          group: byTime ? 'time' : 'count',
          icon: byTime ? Clock : List,
          checked: range === value,
          onPress: () => void choose(value)
        }
      })}
    />
  )
}
