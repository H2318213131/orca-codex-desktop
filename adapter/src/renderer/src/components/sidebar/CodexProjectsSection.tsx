import { useTranslate } from '@/i18n/use-translate'
import { useState, type ReactNode } from 'react'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import {
  SIDEBAR_BOTS_MIN_HEIGHT,
  SIDEBAR_PROJECTS_MIN_LIST_HEIGHT,
  computeSidebarBotsMaxHeight
} from '../../../../shared/sidebar-bots-height'
import { SidebarSectionResizeHandle } from './SidebarBotsSplit'

const limit = `max(${SIDEBAR_BOTS_MIN_HEIGHT}px, 100% - ${SIDEBAR_PROJECTS_MIN_LIST_HEIGHT}px)`
const key = 'orca.sidebar.codexHeightRatio'

function readRatio() {
  try {
    const ratio = Number(window.localStorage.getItem(key))
    return ratio > 0 && ratio < 1 ? ratio : null
  } catch {
    return null
  }
}

function maxHeight(section: HTMLElement) {
  return computeSidebarBotsMaxHeight(0, section.parentElement?.clientHeight ?? 0)
}

export function CodexProjectsSection({
  attached,
  expanded,
  children
}: {
  attached: boolean
  expanded: boolean
  children: ReactNode
}) {
  return attached ? (
    <section className="min-w-0 text-xs">{children}</section>
  ) : (
    <SplitSection expanded={expanded}>{children}</SplitSection>
  )
}

function SplitSection({ expanded, children }: { expanded: boolean; children: ReactNode }) {
  const t = useTranslate()
  const [ratio, setRatio] = useState(readRatio)
  function save(height: number) {
    const total = containerRef.current?.parentElement?.clientHeight
    const next = height && total && height < total ? height / total : null
    setRatio(next)
    try {
      if (next === null) {
        window.localStorage.removeItem(key)
      } else {
        window.localStorage.setItem(key, String(next))
      }
    } catch {
      // The split still works for this session when storage is disabled.
    }
  }
  const { containerRef, isResizing, onResizeStart } = useSidebarResize<HTMLElement>({
    axis: 'y',
    isOpen: expanded,
    width: 0,
    minWidth: SIDEBAR_BOTS_MIN_HEIGHT,
    maxWidth: Infinity,
    deltaSign: 1,
    measureStartSize: (section) => section.offsetHeight,
    measureMaxSize: maxHeight,
    applyRenderedSize: (section, height) => {
      const target = height ? `${height}px` : ratio ? `${ratio * 100}%` : ''
      section.style.height = expanded ? target : ''
      section.style.maxHeight = target ? limit : `min(42vh, ${limit})`
    },
    setWidth: save
  })

  return (
    <section
      ref={containerRef}
      className="relative mx-2 flex min-h-0 shrink-0 flex-col border-b border-worktree-sidebar-section-divider pb-1"
      style={{ minHeight: expanded && ratio ? SIDEBAR_BOTS_MIN_HEIGHT : undefined }}
    >
      {children}
      {expanded && (
        <SidebarSectionResizeHandle
          label={t('sidebar.codexSplit.resize', 'Resize Codex and workspaces')}
          containerRef={containerRef}
          isResizing={isResizing}
          measureMaxSize={maxHeight}
          onStep={(_, height) => save(height)}
          startResize={(event) => {
            if (event.detail >= 2) {
              event.preventDefault()
              save(0)
            } else {
              onResizeStart(event)
            }
          }}
        />
      )}
    </section>
  )
}
