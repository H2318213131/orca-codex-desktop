import { useState, type ReactNode } from 'react'
import type { CodexTabs } from './LocalCodexTabs'
import { ResizeHandle } from '../pane-resize/PaneSplitResizeHandle'
import { useMeasuredWidth } from '../right-sidebar/layout/right-sidebar-measured-width'
import type {
  LocalCodexHistoryApi,
  LocalCodexThread
} from '../../../../shared/ai-vault/contracts/local-codex-history'
export type Props = {
  api: LocalCodexHistoryApi
  thread: LocalCodexThread
  close: () => void
  tabs: CodexTabs
  explorerMount: HTMLDivElement | null
}

type PanelTab =
  | { kind: 'home' | 'changes' | 'sideChats' }
  | { kind: 'file'; path: string; line: number }
  | { kind: 'chat'; thread: LocalCodexThread }

const keyOf = (tab: PanelTab) =>
  tab.kind === 'file' ? `file:${tab.path}` : tab.kind === 'chat' ? tab.thread.id : tab.kind

export function useCodexPanel() {
  const [open, setOpen] = useState(false)
  const [tabs, setTabs] = useState<PanelTab[]>([{ kind: 'home' }])
  const [selected, select] = useState('home')
  const [focusSide, setFocusSide] = useState(false)
  const active = tabs.find((tab) => keyOf(tab) === selected) ?? tabs.at(-1)!
  function show(tab: PanelTab) {
    const id = keyOf(tab)
    setTabs((old) =>
      old.some((item) => keyOf(item) === id)
        ? old.map((item) => (keyOf(item) === id ? tab : item))
        : [...old, tab]
    )
    select(id)
    setOpen(true)
    setFocusSide(tab.kind === 'chat')
  }
  function close(tab: PanelTab) {
    const next = tabs.filter((t) => keyOf(t) !== keyOf(tab))
    if (!next.length) {
      setOpen(false)
      setTabs([{ kind: 'home' }])
      select('home')
    } else {
      setTabs(next)
      if (tab === active) {
        select(keyOf(next.at(-1)!))
      }
    }
  }
  return {
    open,
    setOpen,
    focusSide,
    setFocusSide,
    active,
    show,
    close,
    rows: tabs.map((tab) => ({
      tab,
      id: keyOf(tab),
      active: tab === active,
      activate: () => show(tab),
      close: () => close(tab)
    })),
    beside: (thread: LocalCodexThread) => show({ kind: 'chat', thread }),
    file: (path: string, line = 1) => show({ kind: 'file', path, line })
  }
}

export type CodexPanel = ReturnType<typeof useCodexPanel>
export type PaneProps = Props & {
  focused: boolean
  panel?: CodexPanel
  openInPane?: (thread: LocalCodexThread) => void
  openInPanel?: CodexPanel['file']
}

export function LocalCodexSplit({
  panel,
  children,
  sidebar
}: {
  panel: CodexPanel
  children: ReactNode
  sidebar: ReactNode
}) {
  const [ratio, setRatio] = useState(0.5)
  const [width, setWidth] = useState<number | null>(null)
  const measure = useMeasuredWidth(setWidth)
  const horizontal = !!sidebar && (width ?? 0) >= 800
  return (
    <div
      ref={measure}
      className={horizontal ? 'flex h-full min-w-0 w-full' : 'flex flex-col h-full min-w-0 w-full'}
    >
      <div
        className="flex min-h-0 min-w-0 overflow-hidden"
        style={{ flex: sidebar ? `${ratio} 1 0%` : 1 }}
        onFocusCapture={() => panel.setFocusSide(false)}
      >
        {children}
      </div>
      {sidebar && (
        <>
          <ResizeHandle
            direction={horizontal ? 'horizontal' : 'vertical'}
            gutter
            avoidTabRows={horizontal}
            onResizeStart={() => {}}
            onRatioChange={(value) => setRatio(Math.max(0.35, Math.min(0.65, value)))}
          />
          <div
            data-codex-panel=""
            className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-background"
            style={{ flex: `${1 - ratio} 1 0%` }}
            onFocusCapture={() => panel.setFocusSide(true)}
          >
            {sidebar}
          </div>
        </>
      )}
    </div>
  )
}
