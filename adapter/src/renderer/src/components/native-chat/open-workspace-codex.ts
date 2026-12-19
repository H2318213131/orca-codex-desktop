import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { resolveStructuredAgentSessionOwner } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import {
  localCodexRoot,
  workspaceDraft
} from '../../../../shared/ai-vault/local-codex-workspace-draft'
import { useCodexCatalog } from './local-codex-agents'
import { translate, getIntlLocale } from '@/i18n/i18n'

export function workspaceCodexPath(id: string) {
  const state = useAppStore.getState()
  if (
    !window.api?.aiVault?.localCodex?.manage ||
    !window.api.aiVault.localCodex.send ||
    isFloatingWorkspaceId(id) ||
    resolveStructuredAgentSessionOwner(state, id) !== 'local'
  ) {
    return
  }
  const row = findKnownWorktreeById(state, id, 'local')
  if (!row || ('botOwner' in row && row.botOwner)) {
    return
  }
  return localCodexRoot(row.path)
}

const pending = new Set<string>()
export async function openWorkspaceCodex(id: string) {
  const api = window.api?.aiVault?.localCodex
  if (pending.has(id)) {
    return
  }
  pending.add(id)
  try {
    const root = workspaceCodexPath(id)
    if (!root || !api?.manage) {
      throw new Error('Workspace is unavailable')
    }
    const draft = await workspaceDraft(
      root,
      getIntlLocale().startsWith('zh'),
      () => api.list(),
      api.manage
    )
    const { open, refresh } = useCodexCatalog.getState()
    refresh?.()
    if (
      !open ||
      workspaceCodexPath(id) !== root ||
      useAppStore.getState().activeWorktreeId !== id
    ) {
      throw new Error('Workspace changed')
    }
    open(draft)
  } catch {
    toast.error(
      translate(
        'components.native-chat.workspaceCodex.unavailable',
        'Could not open this workspace in Codex Desktop. Check the directory and any trust prompts, then retry from New tab.'
      )
    )
  } finally {
    pending.delete(id)
  }
}
