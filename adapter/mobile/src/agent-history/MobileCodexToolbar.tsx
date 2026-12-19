import { View, useWindowDimensions } from 'react-native'
import { FolderPlus, PanelsTopLeft, ListTree } from 'lucide-react-native'
import { ListRow } from '../components/list/ListGroup'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export function MobileCodexToolbar({
  native,
  switching,
  addProject,
  startChat,
  toggleView
}: {
  native: boolean
  switching: boolean
  addProject: () => void
  startChat: () => void
  toggleView: () => void
}) {
  const t = useMobileTranslation()
  const { width } = useWindowDimensions()
  const colors = useMobileColors()
  const modeLabel = native
    ? t('codexHost.separate', 'Switch to separate Codex list')
    : t('codexHost.workspace', 'Switch to Orca workspace view')
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 2, maxWidth: 208 }}>
        <ListRow
          wrapTitle
          title={t('codexHost.addProject', 'Add Codex project')}
          leading={width >= 360 ? <FolderPlus size={18} color={colors.textSecondary} /> : undefined}
          onPress={addProject}
        />
      </View>
      <View style={{ flex: 1 }}>
        <ListRow
          accent
          wrapTitle
          title={t('bots.chats.untitled', 'New chat')}
          onPress={startChat}
        />
      </View>
      <NavBarButton
        disabled={switching}
        busy={switching}
        active={native}
        accessibilityLabel={modeLabel}
        icon={native ? ListTree : PanelsTopLeft}
        onPress={toggleView}
      />
    </View>
  )
}
