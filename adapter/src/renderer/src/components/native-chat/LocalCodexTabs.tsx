import { useCallback, useState, type ReactNode, useRef, useLayoutEffect } from 'react'
import { MessageSquare } from 'lucide-react'
import { TerminalTabLeadingIcon } from '../tab-bar/terminal-tabs/TerminalTabLeadingIcon'
import { useCodexCatalog } from './local-codex-agents'
import { useLocalCodexSelection } from './local-codex-selection'
import { visibleCodexState } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { getRuntimePathBasename } from '../../../../shared/file-access/cross-platform-path'
import type { LocalCodexThread } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { EditorFileTabCloseButton } from '../tab-bar/editor-tabs/EditorFileTabCloseButton'
import { getTabRootStateClasses } from '../tab-bar/strip/drop-indicator'
import {
  TAB_CONTAINER_WIDTH_CLASSES,
  TAB_LABEL_WIDTH_CLASSES
} from '../tab-bar/strip/tab-width-rules'
import { TabHoverCard } from '../tab-bar/strip/TabHoverCard'
import { scrollStripSidewaysOnWheel } from '../tab-bar/strip/tab-strip-scroll-metrics'

export function useLocalCodexTabs() {
  const [chats, setChats] = useState<LocalCodexThread[]>([])
  const [files, setFiles] = useState<Record<string, string[]>>({})
  const [file, setFile] = useState<{ path: string; line: number } | null>(null)
  const visit = useCallback((thread: LocalCodexThread) => {
    if (thread.draftTarget) {
      setFile(null)
      return
    }
    setChats((old) =>
      old.some((r) => r.id === thread.id)
        ? old.map((r) => (r.id === thread.id ? thread : r))
        : [...old, thread]
    )
    setFile(null)
  }, [])
  function openFile(id: string, path: string, line = 1) {
    setFiles((old) =>
      old[id]?.includes(path) ? old : { ...old, [id]: [...(old[id] ?? []), path] }
    )
    setFile({ path, line })
  }
  function closeFile(id: string, path: string) {
    setFiles((old) => ({ ...old, [id]: (old[id] ?? []).filter((p) => p !== path) }))
    if (file?.path === path) {
      setFile(null)
    }
  }
  function closeChat(id: string) {
    setChats((old) => old.filter((r) => r.id !== id))
    setFiles((old) => {
      const next = { ...old }
      delete next[id]
      return next
    })
  }
  return {
    chats,
    files,
    file,
    visit,
    openFile,
    closeFile,
    closeChat,
    showChat: () => setFile(null)
  }
}
export type CodexTabs = ReturnType<typeof useLocalCodexTabs>
function tabStatus(row: LocalCodexThread) {
  const state = visibleCodexState(row.activity)
  if (state === 'waiting' || state === 'blocked') {
    return 'permission'
  }
  if (row.draftTarget || state === 'idle' || state === 'unverifiable') {
    return 'inactive'
  }
  return state
}
export function LocalCodexTabs({
  tabs,
  thread,
  title,
  readable,
  open,
  close
}: {
  tabs: CodexTabs
  thread: LocalCodexThread
  title: string
  readable: boolean
  open: (thread: LocalCodexThread) => void
  close: () => void
}) {
  const catalog = useCodexCatalog((s) => (s.list?.workspaceView ? s.list : undefined))
  const unread = useLocalCodexSelection()?.unread
  const live = new Map(catalog?.threads.map((r) => [r.id, r]))
  const chats = tabs.chats
    .map((r) => live.get(r.id) ?? r)
    .filter((r) => (r.group ?? r.project) === (thread.group ?? thread.project))
  if (!chats.some((row) => row.id === thread.id)) {
    chats.push(thread)
  }
  const rows = [
    ...chats.map((r) => ({
      id: r.id,
      label: r.id === thread.id ? title : r.title,
      active: r.id === thread.id && !(readable && tabs.file),
      icon: catalog ? (
        <TerminalTabLeadingIcon
          agent="codex"
          activityStatus={tabStatus(r)}
          shell={undefined}
          showUnreadActivity={!!unread?.has(r.id)}
          isActive={r.id === thread.id && !(readable && tabs.file)}
        />
      ) : (
        <MessageSquare className="size-3.5 shrink-0" />
      ),
      activate: () => open(r),
      close: () => {
        tabs.closeChat(r.id)
        if (r.id === thread.id) {
          const next = chats.findLast((row) => row.id !== r.id)
          if (next) {
            open(next)
          } else {
            close()
          }
        }
      }
    })),
    ...(readable ? (tabs.files[thread.id] ?? []) : []).map((path) => ({
      id: `file:${path}`,
      label: getRuntimePathBasename(path),
      active: tabs.file?.path === path,
      icon: <FileTypeIcon filePath={path} className="size-3.5 shrink-0" />,
      activate: () => tabs.openFile(thread.id, path),
      close: () => tabs.closeFile(thread.id, path)
    }))
  ]
  return <CodexTabStrip rows={rows} />
}

export function CodexTabStrip({
  rows,
  actions
}: {
  rows: {
    id: string
    label: string
    active: boolean
    icon: ReactNode
    activate: () => void
    close: () => void
  }[]
  actions?: ReactNode
}) {
  const active = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = strip.current
    if (!node) {
      return
    }
    const wheel = (event: WheelEvent) => {
      if (node.scrollWidth > node.clientWidth) {
        scrollStripSidewaysOnWheel(node, event)
      }
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [])
  const selected = rows.find((row) => row.active)?.id
  useLayoutEffect(() => {
    const node = strip.current
    if (!selected || !node) {
      return
    }
    const reveal = () => active.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    return () => observer.disconnect()
  }, [selected])
  return (
    <div
      data-local-codex-tabs=""
      className="flex h-(--app-header-height) shrink-0 items-center border-b border-sidebar-border bg-tab-bar px-2 pe-[calc(var(--window-controls-width,0px)+2.5rem)] [[data-shell-card-right-connected]_&]:pe-2"
    >
      <div
        ref={strip}
        className="flex min-w-0 items-center gap-(--tab-strip-gap) overflow-x-auto scrollbar-none"
      >
        {rows.map((row) => (
          <div
            key={row.id}
            ref={row.active ? active : undefined}
            className={`group flex h-pill shrink-0 items-center gap-1 px-2 text-xs ${TAB_CONTAINER_WIDTH_CLASSES} ${getTabRootStateClasses(row.active)}`}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                row.close()
              }
            }}
          >
            <TabHoverCard title={row.label} icon={row.icon} programName="Codex">
              <button
                type="button"
                aria-pressed={row.active}
                onClick={row.activate}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {row.icon}
                <span className={TAB_LABEL_WIDTH_CLASSES}>{row.label}</span>
              </button>
            </TabHoverCard>
            <EditorFileTabCloseButton
              showsSelectionChrome={row.active}
              fileIsDirty={false}
              onClose={row.close}
            />
          </div>
        ))}
      </div>
      {actions}
    </div>
  )
}
