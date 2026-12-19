import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'
import { Pressable, View } from 'react-native'
import {
  nativeChatRailTickCapacity,
  selectNativeChatRailTicks,
  type NativeChatRailItem
} from '../../../../../../src/shared/native-chat/transcript/native-chat-message-rail'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { useMobileUiLocale } from '../../../../i18n/use-mobile-translation'
import { spacing } from '../../../../theme/mobile-theme'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import {
  mobileNativeChatRowAt,
  type MobileNativeChatScrollNode
} from './mobile-native-chat-reading-place'

type Rail = {
  items: readonly NativeChatRailItem[]
  open: () => void
  jump: (id: string) => void
  pending?: string
}
export const MobileMessageRailContext = createContext<Rail | null>(null)
type Position = {
  scroller: () => MobileNativeChatScrollNode | null
  rows: readonly NativeChatMessage[]
  keyOf: (row: NativeChatMessage) => string
}

export function MobileMessageRailFrame({
  children,
  ...position
}: Position & { children: ReactNode }) {
  const rail = useContext(MobileMessageRailContext)
  const colors = useMobileColors()
  if (!rail) {
    return children
  }
  return (
    <View
      collapsable={false}
      style={{ flex: 1, paddingLeft: spacing.sm, backgroundColor: colors.chatCanvas }}
    >
      {children}
      <Ticks {...position} rail={rail} />
    </View>
  )
}

const pitch = spacing.xxl

function Ticks({
  rail: { items, jump, open, pending },
  scroller,
  rows,
  keyOf
}: Position & { rail: Rail }) {
  const colors = useMobileColors()
  const zh = useMobileUiLocale().startsWith('zh')
  const [height, setHeight] = useState(0)
  const [active, setActive] = useState<string>()
  const byRow = useMemo(() => {
    const prompts = new Set(items.map((item) => item.id))
    let current = items.findLast((item) => item.slotIndex === null)?.id
    const map = new Map<string, string | undefined>()
    for (const row of rows) {
      if (prompts.has(row.id)) {
        current = row.id
      }
      map.set(keyOf(row), current)
    }
    return map
  }, [items, rows, keyOf])
  useLayoutEffect(() => {
    const node = scroller()
    if (typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) {
      return
    }
    const update = () => {
      const key = node.scrollTop >= -1 ? undefined : mobileNativeChatRowAt(node, spacing.lg + 1)
      setActive(key === undefined ? items.at(-1)?.id : byRow.get(key))
    }
    update()
    node.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(node)
    if (node.firstElementChild) {
      observer.observe(node.firstElementChild)
    }
    return () => {
      observer.disconnect()
      node.removeEventListener('scroll', update)
    }
  }, [scroller, byRow, items])
  const selected = pending ?? active
  const ticks = selectNativeChatRailTicks({
    items,
    keepIds: [selected ?? null],
    maxTicks: nativeChatRailTickCapacity(height, pitch)
  })
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
        overflow: 'hidden'
      }}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
    >
      {height >= pitch * ticks.length &&
        ticks.map((item) => {
          const marked = item.id === selected
          const label =
            item.text || (item.hasImages ? (zh ? '图片' : 'Image') : zh ? '消息' : 'Message')
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint={
                zh ? '点击跳转，长按查看全部输入' : 'Tap to jump, hold for all messages'
              }
              accessibilityState={{ selected: marked, busy: pending === item.id }}
              onPress={() => jump(item.id)}
              onLongPress={open}
              style={{
                width: spacing.xl,
                height: pitch,
                justifyContent: 'center',
                paddingLeft: spacing.xs
              }}
            >
              <View
                style={{
                  height: marked ? 3 : 2,
                  width: marked ? spacing.lg : spacing.sm,
                  borderRadius: spacing.xxs,
                  backgroundColor: marked ? colors.accentBlue : colors.textSecondary,
                  opacity: marked ? 1 : 0.6
                }}
              />
            </Pressable>
          )
        })}
    </View>
  )
}
