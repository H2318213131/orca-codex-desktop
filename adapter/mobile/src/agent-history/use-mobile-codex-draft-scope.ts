import { useEffect } from 'react'
import {
  loadMobileNativeChatDrafts,
  saveMobileNativeChatDraft
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-persistence'

export function useMobileCodexDraftScope(hostId: string, threadId: string): string {
  // Like bot rooms, use native chat tab scopes. Each thread owns a row even without a worktree.
  const workspaceId = `local-codex:${hostId}:${threadId}`
  const scope = `${hostId}\0${workspaceId}\0composer`
  useEffect(() => {
    void loadMobileNativeChatDrafts(hostId, workspaceId)
    return () => saveMobileNativeChatDraft(scope, 'immediate')
  }, [hostId, workspaceId, scope])
  return scope
}
