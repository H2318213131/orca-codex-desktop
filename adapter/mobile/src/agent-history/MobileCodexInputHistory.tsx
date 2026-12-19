import { useMemo, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, View } from 'react-native'
import { List, Search } from 'lucide-react-native'
import { useCodexInputIndex } from './use-codex-input-index'
import type { LocalCodexPage } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { ListRow } from '../components/list/ListGroup'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import type {
  MobileSessionItemNavigation,
  MobileSessionItemTarget
} from '../session/mobile-session-item-target'
import { spacing } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

function InputList({
  index,
  choose,
  close,
  zh
}: {
  index: ReturnType<typeof useCodexInputIndex>
  choose: (id: string) => void
  close: () => void
  zh: boolean
}) {
  const colors = useMobileColors()
  const [query, setQuery] = useState('')
  const { entries, before, failed, retry } = index
  const needle = query.trim().toLowerCase()
  const title = zh ? '我的输入' : 'My messages'
  return (
    <>
      <SheetHeader title={title} leading={{ label: zh ? '关闭' : 'Close', onPress: close }} />
      <View style={{ marginHorizontal: spacing.md, marginBottom: spacing.sm }}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={zh ? '搜索输入摘要' : 'Search message previews'}
          leading={<Search size={16} color={colors.textSecondary} />}
        />
      </View>
      {failed && (
        <ListRow
          title={
            zh ? '无法读取更早的目录，点此重试' : 'Could not load earlier entries. Tap to retry.'
          }
          onPress={retry}
        />
      )}
      {before && !failed && (
        <ActivityIndicator
          accessibilityLabel={zh ? '正在读取更早的输入' : 'Loading earlier messages'}
        />
      )}
      <FlatList
        data={entries.toReversed().filter((item) => item.text.toLowerCase().includes(needle))}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !before || failed ? (
            <ListRow title={zh ? '没有匹配的输入' : 'No matching messages'} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <ListRow
            wrapTitle
            titleLines={3}
            title={
              item.text || (item.hasImages ? (zh ? '图片' : 'Image') : zh ? '消息' : 'Message')
            }
            subtitle={
              item.id === entries.at(-1)?.id
                ? zh
                  ? '最新输入'
                  : 'Latest message'
                : item.hasImages && item.text
                  ? zh
                    ? '含图片'
                    : 'Includes images'
                  : undefined
            }
            navigates
            onPress={() => choose(item.id)}
          />
        )}
      />
    </>
  )
}

export function useCodexInputHistory(
  client: RpcClient,
  id: string,
  page: LocalCodexPage | undefined,
  notify: (message: string) => void
) {
  const zh = useMobileUiLocale().startsWith('zh')
  const [sheet, setSheet] = useState<'open' | 'closing'>()
  const picked = useRef<string | undefined>(undefined)
  const [target, setTarget] = useState<MobileSessionItemTarget>()
  const index = useCodexInputIndex(client, id, page)
  const before = page?.older?.before ?? null
  const navigation = useMemo<MobileSessionItemNavigation | undefined>(
    () =>
      target
        ? {
            target,
            indexedBefore: before,
            complete: (outcome) => {
              if (outcome === 'missing') {
                notify(
                  zh ? '暂时无法定位这条输入，请重试' : 'Could not locate this message. Try again.'
                )
              }
              setTarget((current) => (current === target ? undefined : current))
            }
          }
        : undefined,
    [target, before, notify, zh]
  )
  const close = () => setSheet('closing')
  const open = () => {
    setTarget(undefined)
    picked.current = undefined
    setSheet('open')
  }
  const rail = {
    items: index.entries,
    open,
    jump: (itemId: string) => setTarget({ sessionId: id, itemId }),
    pending: target?.itemId
  }
  return {
    open,
    rail,
    navigation,
    button: page ? (
      <NavBarButton
        icon={List}
        busy={!!target}
        accessibilityLabel={zh ? '跳转到我的输入' : 'Jump to my messages'}
        onPress={open}
      />
    ) : null,
    sheet:
      page && sheet ? (
        <BottomDrawer
          visible={sheet === 'open'}
          onClose={close}
          fillAvailable
          contentScrollable={false}
          dragContentToDismiss={false}
          onAfterClose={() => {
            const itemId = picked.current
            picked.current = undefined
            setSheet(undefined)
            if (itemId) {
              setTarget({ sessionId: id, itemId })
            }
          }}
        >
          <InputList
            index={index}
            zh={zh}
            close={close}
            choose={(itemId) => {
              picked.current = itemId
              close()
            }}
          />
        </BottomDrawer>
      ) : null
  }
}
