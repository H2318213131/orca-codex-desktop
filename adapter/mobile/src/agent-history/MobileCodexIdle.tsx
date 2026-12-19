import { ScrollView, Text } from 'react-native'
import { useIdlePreferences, useCodexPresence } from '../../../src/shared/ai-vault/use-codex-idle'
import type { Manage } from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import { useMobileNativeChatDraftHasText } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import { useMobileNativeChatDraftInputs } from '../session/native-chat/composer/drafts/mobile-native-chat-draft-inputs'
import { TextField } from '../components/composer-input/TextField'
import { MobileSegmentedControl } from '../components/controls/MobileSegmentedControl'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { spacing } from '../theme/mobile-theme'
export function useMobileCodexPresence(id: string, scope: string, manage?: Manage, turn?: string) {
  const inputs = useMobileNativeChatDraftInputs(scope)
  const text = useMobileNativeChatDraftHasText(scope)
  useCodexPresence(
    id,
    manage,
    !!(
      text ||
      inputs.images.length ||
      inputs.files.length ||
      inputs.pending ||
      inputs.skills.length
    ),
    turn
  )
}
export function MobileCodexIdle({
  id,
  manage,
  zh,
  close
}: {
  id: string
  manage: Manage
  zh: boolean
  close: () => void
}) {
  const ui = useIdlePreferences(id, manage, zh)
  const colors = useMobileColors()
  return (
    <BottomDrawer visible onClose={close} contentScrollable={false}>
      <SheetHeader
        title={ui.title}
        leading={{ label: zh ? '返回' : 'Back', onPress: close }}
        trailing={{
          label: ui.saveLabel,
          onPress: () => void ui.save(),
          disabled: !ui.ready || !ui.valid,
          busy: ui.busy
        }}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}
      >
        {ui.ready &&
          ui.groups.map((g) => (
            <MobileSegmentedControl
              key={g.items[0]!.value}
              fill
              onSheet
              segments={g.items}
              selected={g.value}
              onSelect={g.select}
              disabled={ui.busy}
            />
          ))}
        {ui.fields.map((f) => (
          <TextField
            key={f.label}
            label={f.label}
            value={f.text}
            onChangeText={f.set}
            keyboardType="number-pad"
            editable={!ui.busy}
          />
        ))}
        {!!ui.summary && <Text style={{ color: colors.textPrimary }}>{ui.summary}</Text>}
        <Text style={{ color: colors.textSecondary }}>{ui.info}</Text>
        {!!ui.error && <Text style={{ color: colors.statusRed }}>{ui.error}</Text>}
      </ScrollView>
    </BottomDrawer>
  )
}
