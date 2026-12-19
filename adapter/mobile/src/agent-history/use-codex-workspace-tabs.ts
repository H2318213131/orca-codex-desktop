import { tabGroup, type MobileSessionTabSummary } from '../session/tabs/mobile-session-tab-rows'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import {
  visibleCodexState,
  type LocalCodexThread
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { getRuntimePathBasename } from '../../../src/shared/file-access/cross-platform-path'
import type { FilePane } from './MobileCodexWorkspaceFiles'
import { useState } from 'react'

type Tabs = { chats: string[]; files: string[]; forks: string[]; sides: LocalCodexThread[] }
const empty: Tabs = { chats: [], files: [], forks: [], sides: [] }
export function useCodexWorkspaceTabs(
  host: string | undefined,
  project: string | undefined,
  chat: string | undefined
) {
  const key = JSON.stringify([host, project])
  const [byProject, setTabs] = useState<Record<string, Tabs>>({})
  const tabs = byProject[key] ?? empty
  const update = (fn: (current: Tabs) => Tabs) =>
    setTabs((old) => ({ ...old, [key]: fn(old[key] ?? empty) }))
  const openChat = (id: string) =>
    update((current) =>
      current.chats.includes(id) ? current : { ...current, chats: [...current.chats, id] }
    )
  const visit = JSON.stringify([key, chat])
  const [lastVisit, setLastVisit] = useState<string>()
  if (lastVisit !== visit) {
    setLastVisit(visit)
    if (chat && !tabs.chats.includes(chat)) {
      openChat(chat)
    }
  }
  return {
    ...tabs,
    openChat,
    rememberSide: (row: LocalCodexThread) =>
      update((current) => ({
        ...current,
        sides: [...current.sides.filter((s) => s.id !== row.id), row]
      })),
    rememberFork: (id: string) =>
      update((current) =>
        current.forks.includes(id) ? current : { ...current, forks: [...current.forks, id] }
      ),
    addFile: (path: string) =>
      update((current) =>
        current.files.includes(path) ? current : { ...current, files: [...current.files, path] }
      ),
    closeFile: (path: string) =>
      update((current) => ({ ...current, files: current.files.filter((file) => file !== path) })),
    closeChat: (id: string) =>
      update((current) => ({
        ...current,
        chats: current.chats.filter((chat) => chat !== id),
        sides: current.sides.filter((s) => s.id !== id)
      }))
  }
}
export type CodexWorkspaceTabs = ReturnType<typeof useCodexWorkspaceTabs>
function openChats(
  thread: LocalCodexThread,
  siblings: LocalCodexThread[],
  tabs: CodexWorkspaceTabs,
  includeCurrent: boolean
) {
  const available = new Map(siblings.filter((r) => !r.access).map((r) => [r.id, r]))
  for (const row of tabs.sides) {
    if (row.sideParent && available.has(row.sideParent)) {
      available.set(row.id, row)
    }
  }
  available.set(thread.id, thread)
  return [...new Set(includeCurrent ? [...tabs.chats, thread.id] : tabs.chats)].flatMap(
    (id) => available.get(id) ?? []
  )
}

export function codexTabPresentation(
  thread: LocalCodexThread,
  siblings: LocalCodexThread[],
  tabs: CodexWorkspaceTabs,
  file: FilePane | undefined,
  readable: boolean,
  setFile: (pane?: FilePane) => void,
  select: (row: LocalCodexThread) => void
) {
  const chats = openChats(thread, siblings, tabs, !file)
  const entries: MobileSessionTabSummary[] = chats.map((row) => {
    const dotState = visibleCodexState(row.activity)
    return {
      title: row.title || row.id,
      agentId: 'codex',
      unread: false,
      dotState,
      group: tabGroup(dotState),
      tab: {
        type: 'agent-session',
        agent: 'codex',
        sessionId: row.id,
        id: row.id,
        title: row.title,
        isActive: !file && row.id === thread.id,
        ...(tabs.forks.includes(row.id) ? { forked: true as const } : {})
      }
    }
  })
  if (readable) {
    for (const path of tabs.files) {
      const title = getRuntimePathBasename(path)
      entries.push({
        title,
        agentId: null,
        unread: false,
        dotState: undefined,
        group: 'other',
        tab: {
          type: 'file',
          id: 'file:' + path,
          title,
          filePath: path,
          relativePath: path,
          isDirty: false,
          isActive: file?.kind === 'preview' && file.path === path
        }
      })
    }
  }

  const activeId = file ? (file.kind === 'preview' ? 'file:' + file.path : null) : thread.id
  const choose = (tab: MobileSessionTab) => {
    if (tab.type === 'file') {
      setFile({ kind: 'preview', path: tab.relativePath, line: 1 })
    } else {
      setFile(undefined)
      const row = chats.find((r) => r.id === tab.id)
      if (row && row.id !== thread.id) {
        select(row)
      }
    }
  }
  return { chats, entries, activeId, choose }
}
