import { useState } from 'react'
import { MAX_REMINDER_TURNS } from '../../../../../src/shared/native-chat/settings/native-chat-context-warning'
import { Text } from 'react-native'
import { ListRow } from '../../../components/list/ListGroup'
import { MobileSlider } from '../../../components/controls/MobileSlider'
import { StackedRow } from '../../../settings/native-chat-text-controls'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import type { ContextPreference } from './mobile-context-thresholds'

export function MobileContextThresholdControls({ limits, save }: ContextPreference) {
  const t = useMobileTranslation(),
    colors = useMobileColors()
  const [next, setNext] = useState(limits),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false)
  return (
    <>
      {(['warning', 'critical'] as const).map((key) => {
        const title =
          key === 'warning'
            ? t('chat.contextUsage.warnAt', 'Warn at remaining (%)')
            : t('chat.contextUsage.redAt', 'Red at remaining (%)')
        const min = key === 'warning' ? next.critical + 1 : 0,
          max = key === 'critical' ? next.warning - 1 : 100
        return (
          <StackedRow key={key} title={title} value={next[key] + '%'}>
            <MobileSlider
              value={next[key]}
              min={min}
              max={max}
              disabled={busy || min === max}
              onValueChange={(value) => setNext((old) => ({ ...old, [key]: value }))}
              accessibilityLabel={title}
            />
          </StackedRow>
        )
      })}
      <StackedRow
        title={t('chat.contextUsage.turns', 'Remind again after (turns)')}
        value={String(next.reminderTurns)}
      >
        <MobileSlider
          value={next.reminderTurns}
          min={1}
          max={MAX_REMINDER_TURNS}
          disabled={busy}
          onValueChange={(reminderTurns) => setNext((old) => ({ ...old, reminderTurns }))}
          accessibilityLabel={t('chat.contextUsage.turns', 'Remind again after (turns)')}
        />
      </StackedRow>
      <ListRow
        title={t('chat.contextUsage.save', 'Save thresholds')}
        disabled={
          !save ||
          busy ||
          (next.warning === limits.warning &&
            next.critical === limits.critical &&
            next.reminderTurns === limits.reminderTurns)
        }
        onPress={async () => {
          if (!save || busy) {
            return
          }
          setBusy(true)
          setError(false)
          try {
            await save(next)
          } catch {
            setError(true)
          } finally {
            setBusy(false)
          }
        }}
      />
      {error && (
        <Text style={{ color: colors.statusRed }}>
          {t('chat.contextUsage.saveFailed', 'Could not save context thresholds.')}
        </Text>
      )}
    </>
  )
}
