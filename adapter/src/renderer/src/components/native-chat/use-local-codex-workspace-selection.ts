import { useState, useCallback, useEffect, useMemo } from 'react'
import type { LocalCodexThread } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { useLocalCodexNotices } from './use-local-codex-notices'
import { useLocalCodexTabs } from './LocalCodexTabs'
import { useAppStore } from '@/store'
import type { AppChromeLayout } from '@/app-shell/chrome/use-app-chrome-layout'
export function useLocalCodexWorkspaceSelection(layout: AppChromeLayout) {
  const [selected, select] = useState<LocalCodexThread | null>(null)
  const tabs = useLocalCodexTabs()
  const { visit } = tabs
  const [explorerMount, setExplorerMount] = useState<HTMLDivElement | null>(null)
  const worktree = useAppStore((state) => state.activeWorktreeId)
  const close = useCallback(() => select(null), [])
  useEffect(() => {
    close()
  }, [worktree, close])
  const showCodex = useCallback(
    (thread: LocalCodexThread) => {
      useAppStore.getState().setActiveView('terminal')
      visit(thread)
      select(thread)
    },
    [visit]
  )
  const api = window.api?.aiVault?.localCodex
  const reading =
    layout.activeView === 'terminal' && !layout.creationLayoutActive && selected !== null && !!api
  const { unread, open } = useLocalCodexNotices(
    api,
    reading && !tabs.file ? selected?.id : undefined,
    showCodex
  )
  const selection = useMemo(
    () => ({
      selected: reading ? selected : null,
      open,
      close,
      unread,
      explorerMount: setExplorerMount
    }),
    [reading, selected, open, close, unread]
  )
  return { api, selection, reading, selected, close, tabs, explorerMount }
}
