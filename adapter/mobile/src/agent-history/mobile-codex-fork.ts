import {
  useLocalCodexFork,
  type ForkTools
} from '../../../src/shared/ai-vault/use-local-codex-fork'
import type { MobileNativeChatFork } from '../session/native-chat/history/use-mobile-native-chat-fork'
const subscribe = () => () => {}
export function useMobileCodexFork(
  ...args: Parameters<typeof useLocalCodexFork>
):
  | (MobileNativeChatFork & ForkTools & { sideChat: (question: string) => Promise<boolean> })
  | null {
  const fork = useLocalCodexFork(...args)
  if (!fork) {
    return null
  }
  return {
    subscribe,
    choice: fork.choice,
    openSide: fork.openSide,
    commandOffered: () => true,
    forkLatest: fork.forkLatest,
    sideChat: fork.sideChat,
    offerFor: (m) =>
      !fork.forkableItemIds.has(m.id)
        ? 'hidden'
        : fork.pendingItemId !== null
          ? 'disabled'
          : 'available',
    fork: (m) => {
      void fork.submit(m.id)
    }
  }
}
