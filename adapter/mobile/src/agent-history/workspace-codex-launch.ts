import { Alert } from 'react-native'
import {
  CODEX_ACTIVE_GROUP,
  codexActivePane
} from '../../../src/shared/ai-vault/local-codex-active'
import {
  LOCAL_CODEX_MOBILE_READ,
  LOCAL_CODEX_MOBILE_SEND
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  CODEX_DESKTOP_LABEL,
  localCodexRoot,
  workspaceDraft
} from '../../../src/shared/ai-vault/local-codex-workspace-draft'
import { isPersonWorkspaceKey } from '../../../src/shared/workspace/identity/person-workspace-key'
import { isFloatingWorkspaceId } from '../../../src/shared/workspace/identity/floating-workspace-worktree'
import { sessionWorktreeRecordRead } from '../worktree/catalog/session-worktree-record-operations'
import { readCatalog, manageDesktop } from './mobile-local-codex'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { translate } from '../i18n/mobile-i18n'

export const PROJECTLESS_DRAFT_ID = 'draft:chats'

export function allowsDesktopChat(capabilities?: readonly string[]) {
  return (
    !!capabilities?.includes(LOCAL_CODEX_MOBILE_READ) &&
    capabilities.includes(LOCAL_CODEX_MOBILE_SEND)
  )
}
export const desktopOption = {
  agent: 'codex',
  label: CODEX_DESKTOP_LABEL,
  nativeChatDefault: true
} as const
export function codexRoute(hostId: string, id: string) {
  return `/h/${encodeURIComponent(hostId)}/session/${CODEX_ACTIVE_GROUP}?paneKey=${encodeURIComponent(codexActivePane(id))}` as const
}

export async function mobileWorkspaceDraft(
  client: RpcClient,
  worktreeId: string,
  expected?: string | null
) {
  if (!worktreeId || isPersonWorkspaceKey(worktreeId) || isFloatingWorkspaceId(worktreeId)) {
    throw new Error('Unsupported workspace')
  }
  const reply = await sessionWorktreeRecordRead.request(client, { worktree: 'id:' + worktreeId })
  const result = sessionWorktreeRecordRead.interpret(reply)
  const row = result.accepted ? result.value : undefined
  const root = localCodexRoot(row?.path)
  if (
    !row ||
    (row.id ?? row.worktreeId) !== worktreeId ||
    (row.hostId ?? 'local') !== 'local' ||
    !root ||
    (expected && root !== localCodexRoot(expected))
  ) {
    throw new Error('Workspace unavailable')
  }
  return workspaceDraft(
    root,
    false,
    () => readCatalog(client),
    (action) => manageDesktop(client, action)
  )
}
export function reportDesktopFailure() {
  Alert.alert(
    desktopOption.label,
    translate(
      'codexHost.workspaceUnavailable',
      'Could not open this workspace in Codex Desktop. Check the directory and any trust prompts, then retry from New tab.'
    )
  )
}
