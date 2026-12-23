import { View, Text } from 'react-native'
import { useSkydive } from '../../../src/shared/ai-vault/use-skydive'
import {
  useMobileChatDictation,
  MobileChatDictationScope
} from '../session/use-mobile-chat-dictation'
import { MobileNativeChatComposerMic } from '../session/native-chat/composer/dictation/MobileNativeChatComposerMic'
import { HOST_INDEX_ROUTE } from '../navigation/host-stack-navigation'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { TextField } from '../components/composer-input/TextField'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { ListGroup, ListRow } from '../components/list/ListGroup'
import { useMobileUiLocale, useMobileTranslation } from '../i18n/use-mobile-translation'
import { useThemedStyles } from '../theme/themed-styles'
import { newWorktreeFormStylesSheet } from '../new-workspace/creation/forms/new-worktree-form-styles'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop } from './mobile-local-codex'

export function SkydiveSheetContent({
  client,
  hostId,
  back
}: {
  client: RpcClient
  hostId: string
  back: () => void
}) {
  const t = useMobileTranslation()
  const title = t('codexHost.skydive', 'Skydive')
  const zh = useMobileUiLocale().startsWith('zh')
  const styles = useThemedStyles(newWorktreeFormStylesSheet)
  const sky = useSkydive((a) => manageDesktop(client, a), randomV4Uuid, zh)
  const key = 'skydive:' + hostId
  const d = useMobileChatDictation({
    client,
    hostId,
    connected: client.getState() === 'connected',
    onBack: back,
    route: {
      key,
      name: HOST_INDEX_ROUTE,
      title,
      paneKey: undefined,
      href: '/h/' + encodeURIComponent(hostId)
    },
    draft: { key, edit: sky.setText }
  })
  return (
    <MobileChatDictationScope client={client} dictation={d}>
      <SheetHeader title={title} onBack={{ label: t('common.back', 'Back'), onPress: d.back }} />
      <View style={styles.options}>
        <Text style={styles.setupLabel}>{sky.hint}</Text>
        <TextField
          multiline
          maxLength={4000}
          value={sky.text}
          onChangeText={sky.setText}
          accessibilityLabel={title}
          placeholder={t('codexHost.skydiveText', 'Enter a task for this PC')}
          trailing={<MobileNativeChatComposerMic {...d.questionMic} disabled={sky.busy} />}
        />
        <Text style={styles.setupLabel}>{sky.status}</Text>
        {sky.notice ? <Text style={styles.setupLabel}>{sky.notice}</Text> : null}
        <SheetPrimaryButton
          label={sky.title}
          busy={sky.busy}
          disabled={sky.disabled || d.mic.micActive || d.mic.micProcessing}
          onPress={sky.submit}
        />
        <ListGroup>
          <ListRow
            title={sky.stop}
            destructive
            disabled={!sky.connected || sky.busy}
            onPress={() => void sky.run('stop')}
          />
        </ListGroup>
      </View>
    </MobileChatDictationScope>
  )
}
