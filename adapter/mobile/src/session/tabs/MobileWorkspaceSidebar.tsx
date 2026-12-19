import { useCallback, useRef, type ReactNode } from 'react'
import {
  Pressable,
  ScrollView,
  Text,
  View,
  type HostInstance,
  type ScrollViewInstance
} from 'react-native'
import { MotionView } from '../../components/motion/css-transition'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Plus } from 'lucide-react-native'
import { pressFeedbackStyle } from '../../components/controls/press-feedback'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useReduceMotion } from '../../platform/accessibility/use-reduced-motion'
import { feedback, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { SidebarFade } from './MobileSessionSidebarFade'
import type { MobileSessionSidebar as SidebarState } from './use-mobile-session-sidebar'
const PILL_HEIGHT = 48

export function MobileWorkspaceSidebar({
  name,
  place,
  status,
  sidebar,
  createDisabled,
  onNewTab,
  children,
  overlay
}: {
  name: string
  place: string
  status?: ReactNode
  sidebar: SidebarState
  createDisabled: boolean
  onNewTab: () => void
  children: (reveal: (row: HostInstance) => void) => ReactNode
  overlay?: ReactNode
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const insets = useSafeAreaInsets()
  const pillBottom = insets.bottom + spacing.md
  const reduceMotion = useReduceMotion()
  // Opening on a long list shows the current tab: scrolled to a third of the way down, once.
  const scrollRef = useRef<ScrollViewInstance>(null)
  const contentRef = useRef<HostInstance>(null)
  const frame = useRef({ height: 0, top: 0, covered: 0 })
  frame.current.top = insets.top + spacing.md
  frame.current.covered = pillBottom + PILL_HEIGHT + spacing.lg
  const revealed = useRef(false)
  const revealCurrent = useCallback((row: HostInstance) => {
    if (revealed.current) {
      return
    }
    revealed.current = true
    // A frame later, so the folds above it have their heights.
    requestAnimationFrame(() => {
      const content = contentRef.current
      if (content === null) {
        return
      }
      row.measureLayout(content, (_x, y, _width, height) => {
        const { height: viewport, top, covered } = frame.current
        const rowTop = top + y
        if (viewport === 0 || rowTop + height <= viewport - covered) {
          return
        }
        scrollRef.current?.scrollTo({ y: Math.max(0, rowTop - viewport / 3), animated: false })
      })
    })
  }, [])
  return (
    <View style={styles.panel}>
      <ScrollView
        ref={scrollRef}
        onLayout={(event) => {
          frame.current.height = event.nativeEvent.layout.height
        }}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.md,
            paddingBottom: pillBottom + PILL_HEIGHT + spacing.lg
          }
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View ref={contentRef}>
          <View style={styles.title}>
            <Text style={styles.titleText} numberOfLines={2} accessibilityRole="header">
              {name}
            </Text>
            <View style={styles.placeRow}>
              {status}
              <Text style={styles.placeText} numberOfLines={1}>
                {place}
              </Text>
            </View>
          </View>
          {children(revealCurrent)}
        </View>
      </ScrollView>
      <SidebarFade height={pillBottom + PILL_HEIGHT + spacing.xl} />
      <Pressable
        style={[styles.pillAnchor, { bottom: pillBottom }]}
        disabled={createDisabled}
        onPress={() => {
          // The New tab sheet covers everything; the new tab opens onto the session, not the sidebar.
          if (!sidebar.docked) {
            sidebar.close()
          }
          onNewTab()
        }}
        accessibilityRole="button"
        accessibilityState={{ disabled: createDisabled }}
      >
        {({ pressed }) => (
          <MotionView
            style={[
              styles.pill,
              pressFeedbackStyle('surface', pressed, {
                fill: colors.translucentFill,
                reduceMotion
              }),
              createDisabled && styles.pillDisabled
            ]}
          >
            <Plus size={18} color={colors.onCreateActionFill} strokeWidth={2.4} />
            <Text style={styles.pillText}>{t('session.sheets.newTab', 'New tab')}</Text>
          </MotionView>
        )}
      </Pressable>
      {overlay}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors, scheme) => ({
  panel: {
    flex: 1,
    backgroundColor: scheme === 'dark' ? colors.bgPanel : colors.bgRaised
  },
  // Row fills run 8 pt in from the panel's left and 4 from its right, so marks sit 20 pt in.
  content: { paddingLeft: spacing.sm, paddingRight: spacing.xs },
  // A drawer's title, not a page's: 18 pt, with the repository under it.
  title: { paddingLeft: spacing.md, paddingRight: spacing.sm, gap: spacing.xxs },
  titleText: { ...type.detailTitle, color: colors.textPrimary },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm, minWidth: 0 },
  placeText: { ...type.rowSubtitle, flexShrink: 1, color: colors.textSecondary },
  pillAnchor: { position: 'absolute', right: spacing.lg },
  // Home's create button, as a labelled pill: the app's one create colour.
  pill: {
    height: PILL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.lg,
    paddingRight: spacing.lgx,
    borderRadius: radii.pill,
    backgroundColor: colors.createActionFill,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6
  },
  pillDisabled: { opacity: feedback.disabledOpacity },
  pillText: { ...type.button, color: colors.onCreateActionFill }
}))
