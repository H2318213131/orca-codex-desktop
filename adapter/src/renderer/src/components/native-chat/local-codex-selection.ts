import { createContext, useContext } from 'react'
import type { LocalCodexThread } from '../../../../shared/ai-vault/contracts/local-codex-history'

export const LocalCodexSelection = createContext<{
  explorerMount?: (node: HTMLDivElement | null) => void
  unread?: ReadonlySet<string>
  selected: LocalCodexThread | null
  open: (thread: LocalCodexThread) => void
  close: () => void
} | null>(null)

export function useLocalCodexSelection() {
  return useContext(LocalCodexSelection)
}
