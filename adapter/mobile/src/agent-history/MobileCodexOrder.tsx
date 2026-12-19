import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import { DragReorderList } from '../components/reorder/DragReorderList'
import type { WrapReorderTarget } from '../components/reorder/DragReorderRow'
import type { DragReorderMove } from '../components/reorder/drag-reorder-positions'

type Item = { id: string }
const key = (row: Item) => row.id
// The host already owns the scrolling SectionList. The project and chat lists share its viewport.
export function MobileCodexOrder<T extends Item>({
  items,
  enabled,
  canMove,
  move,
  render
}: {
  items: T[]
  enabled: boolean
  canMove?: (row: T) => boolean
  move: (change: DragReorderMove) => boolean
  render: (row: T, wrap: WrapReorderTarget, sortable: boolean) => ReactNode
}) {
  const root = useRef<ComponentRef<typeof View>>(null)
  const scrolling = useRef<HTMLElement | null>(null)
  const held = useRef(false)
  const suppress = useRef(false)
  const scrollOffsetY = useSharedValue(0),
    scrollContentHeight = useSharedValue(0)
  const sortable = enabled && items.filter((row) => !canMove || canMove(row)).length > 1
  useEffect(() => {
    const node = root.current
    if (!sortable || Platform.OS !== 'web' || !(node instanceof HTMLElement)) {
      return
    }
    let parent = node.parentElement
    while (parent && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
      parent = parent.parentElement
    }
    scrolling.current = parent
    const start = () => {
      suppress.current = false
      if (parent) {
        scrollOffsetY.value = parent.scrollTop
        scrollContentHeight.value = parent.scrollHeight
      }
    }
    const hold = (event: TouchEvent) => {
      if (held.current) {
        if (event.cancelable) {
          event.preventDefault()
        }
      }
    }
    const click = (event: MouseEvent) => {
      if (suppress.current && event.detail !== 0) {
        event.preventDefault()
        event.stopPropagation()
        suppress.current = false
      }
    }
    const context = (event: Event) => event.preventDefault()
    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('pointerdown', start, true)
    node.addEventListener('touchmove', hold, { passive: false })
    node.addEventListener('click', click, true)
    node.addEventListener('contextmenu', context)
    return () => {
      scrolling.current = null
      node.removeEventListener('touchstart', start)
      node.removeEventListener('pointerdown', start, true)
      node.removeEventListener('touchmove', hold)
      node.removeEventListener('click', click, true)
      node.removeEventListener('contextmenu', context)
    }
  }, [sortable, scrollOffsetY, scrollContentHeight])
  function viewport() {
    const node = scrolling.current
    if (!node) {
      return null
    }
    const bounds = node.getBoundingClientRect()
    return {
      pageY: bounds.top,
      height: bounds.height,
      scroll: (offset: number) => {
        node.scrollTop = offset
      }
    }
  }
  if (!sortable) {
    return (
      <>
        {items.map((row) => (
          <View key={row.id}>{render(row, (content) => content, false)}</View>
        ))}
      </>
    )
  }
  return (
    <View ref={root} collapsable={false}>
      <DragReorderList
        items={items}
        itemKey={key}
        canMove={canMove}
        rowPresentation="plain"
        scrollOffsetY={scrollOffsetY}
        scrollContentHeight={scrollContentHeight}
        webViewport={Platform.OS === 'web' ? viewport : undefined}
        onDragActiveChange={(active) => {
          held.current = active
          if (active) {
            suppress.current = true
          }
        }}
        onMove={move}
        renderRow={(item, _handle, wrap) => render(item, wrap, !canMove || canMove(item))}
      />
    </View>
  )
}
