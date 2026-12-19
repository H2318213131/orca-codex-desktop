import { ActivityIndicator, ScrollView, Text, View } from 'react-native'
import { useState } from 'react'
import { Pin, PinOff } from 'lucide-react-native'
import { suppressTouchRelease } from '../components/sheets/suppress-touch-release'
import type { LocalTools } from '../../../src/shared/ai-vault/use-local-codex-tools'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { TextField } from '../components/composer-input/TextField'
import { ListRow } from '../components/list/ListGroup'
import { MobileNativeChatDiffCard } from '../session/native-chat/transcript/tool-results/MobileNativeChatDiffCard'
import { spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export function MobileCodexTools({ tools, zh }: { tools: LocalTools; zh: boolean }) {
  const colors = useMobileColors()
  const [menu, setMenu] = useState<string>()
  const selected = menu ? tools.rows.find((row) => row.key === menu && row.pin) : undefined
  if (menu && (!selected || !tools.visible)) {
    setMenu(undefined)
  }
  if (!tools.visible) {
    return null
  }
  if (tools.choosing) {
    return (
      <ActionSheetModal
        visible
        title={tools.title}
        onClose={tools.close}
        actions={tools.rows.map((row) => ({
          label: row.label,
          hint: row.note,
          skipAutoClose: true,
          onPress: () => row.press?.()
        }))}
      />
    )
  }
  return (
    <BottomDrawer
      visible
      onClose={tools.close}
      fillAvailable
      contentScrollable={false}
      dragContentToDismiss={false}
    >
      <SheetHeader
        title={tools.title}
        leading={{
          label: tools.back ? (zh ? '返回' : 'Back') : zh ? '关闭' : 'Close',
          onPress: tools.back ?? tools.close
        }}
      />
      {tools.search && (
        <View style={{ marginHorizontal: spacing.md }}>
          <TextField
            value={tools.query}
            onChangeText={tools.search}
            placeholder={zh ? '搜索当前目录中的文件' : 'Search files in this folder'}
          />
        </View>
      )}
      <ScrollView
        key={tools.title}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: spacing.xxl }}
      >
        {tools.rows.map((row) => (
          <ListRow
            key={row.key ?? row.label}
            title={row.label}
            subtitle={row.note}
            wrapTitle
            titleLines={4}
            navigates={!!row.press}
            disabled={tools.busy}
            onPress={row.press}
            onLongPress={
              row.pin
                ? () => {
                    suppressTouchRelease()
                    setMenu(row.key)
                  }
                : undefined
            }
          />
        ))}
        {tools.busy && <ActivityIndicator />}
        {tools.error && <ListRow title={tools.error} wrapTitle />}
        {tools.patches.map(({ key, file }) => (
          <MobileNativeChatDiffCard key={key} file={file} fontScale={1} initialOpen />
        ))}
        {tools.text !== undefined && (
          <Text
            selectable
            style={{ color: colors.textPrimary, padding: spacing.lg, fontFamily: 'monospace' }}
          >
            {tools.text}
          </Text>
        )}
      </ScrollView>
      {selected?.pin && (
        <ActionSheetModal
          visible
          title={selected.label}
          onClose={() => setMenu(undefined)}
          actions={[
            {
              label: selected.pin.label,
              icon: selected.pin.pinned ? PinOff : Pin,
              disabled: tools.busy,
              onPress: selected.pin.press
            }
          ]}
        />
      )}
    </BottomDrawer>
  )
}
