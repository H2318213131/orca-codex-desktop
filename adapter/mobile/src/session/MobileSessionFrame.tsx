import type { MobileSessionTabSwipe } from './tabs/use-mobile-session-tab-swipe'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { View, StyleSheet, type HostInstance } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { GestureDetector } from 'react-native-gesture-handler'
import { NavBar, NavBarRefreshLine } from '../components/nav-bar/NavBar'
import { useTopChromeSpace } from '../layout/use-top-chrome-space'
import { useKeyboardPersistingTaps } from '../platform/keyboard/keyboard-persisting-taps'
import { stylesSheet } from './mobile-session-styles'
import { useThemedStyles } from '../theme/themed-styles'
import { MobileSessionSidebarStage } from './tabs/MobileSessionSidebarStage'
import { SidebarPageDragContext } from './tabs/sidebar-page-drag'

export function MobileSessionFrame({
  rootRef,
  sidebar,
  cardLabel,
  panel,
  children,
  sheets
}: ComponentProps<typeof MobileSessionSidebarStage> & {
  rootRef?: Ref<HostInstance>
  sheets?: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View ref={rootRef} style={styles.container}>
      <MobileSessionSidebarStage sidebar={sidebar} cardLabel={cardLabel} panel={panel}>
        <View style={styles.kavInner}>
          <SidebarPageDragContext.Provider value={sidebar.pageDrag}>
            {children}
          </SidebarPageDragContext.Provider>
        </View>
      </MobileSessionSidebarStage>
      {sheets}
    </View>
  )
}
export function MobileSessionBar({
  leading,
  title,
  trailing,
  gesture,
  showRefreshLine,
  children
}: {
  leading: ReactNode
  title: ReactNode
  trailing: ReactNode
  gesture?: MobileSessionTabSwipe['gesture']
  showRefreshLine?: boolean
  children?: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  const topChrome = useTopChromeSpace()
  const keepsKeyboard = useKeyboardPersistingTaps('handled')
  const bar = (
    <View ref={keepsKeyboard}>
      <SafeAreaView
        style={[
          // Every tab is one ground from the top: the header sits on the canvas, with no line under it.
          styles.sessionChrome,
          topChrome.space && {
            paddingLeft: topChrome.space.left,
            paddingRight: topChrome.space.right,
            minHeight: topChrome.space.minHeight
          }
        ]}
        edges={topChrome.space ? [] : ['top']}
      >
        <NavBar leading={leading} center={title} trailing={trailing} style={barStyles.inChrome} />
        {showRefreshLine ? <NavBarRefreshLine /> : null}
      </SafeAreaView>
    </View>
  )
  return (
    <View ref={topChrome.ref} onLayout={topChrome.onLayout}>
      {gesture ? (
        <GestureDetector gesture={gesture} touchAction="pan-y">
          {bar}
        </GestureDetector>
      ) : (
        bar
      )}
      {children}
    </View>
  )
}
const barStyles = StyleSheet.create({
  // The session chrome already draws the background.
  inChrome: {
    backgroundColor: 'transparent',
    borderBottomWidth: 0
  }
})
