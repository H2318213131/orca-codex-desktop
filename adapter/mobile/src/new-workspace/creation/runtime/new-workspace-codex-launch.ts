import { Alert } from 'react-native'
import type { ExecutionHostId } from '../../../../../src/shared/execution-host/execution-host'
import {
  allowsDesktopChat,
  PROJECTLESS_DRAFT_ID,
  mobileWorkspaceDraft,
  reportDesktopFailure,
  desktopOption
} from '../../../agent-history/workspace-codex-launch'
import { createdSetupNeedsNewerHostLine } from '../../../host-new-worktree-session-route'
import type { NewWorktreeModalProps, MobileWorkspaceRepo } from '../forms/new-worktree-modal-types'

type Client = NewWorktreeModalProps['client']
function supportsDesktop(props: NewWorktreeModalProps) {
  return (
    props.visible &&
    !props.folderLaunch &&
    props.hostId &&
    props.client &&
    allowsDesktopChat(props.hostCapabilities)
  )
}

export function desktopActions(props: NewWorktreeModalProps) {
  const open = props.onOpenCodexChat
  return open && supportsDesktop(props) && props.client && props.hostId
    ? {
        onOpenCodexChat: () => open(PROJECTLESS_DRAFT_ID),
        skydive: { client: props.client, hostId: props.hostId }
      }
    : {}
}

export function desktopScopeFor(
  props: NewWorktreeModalProps,
  client: Client,
  server: ExecutionHostId | undefined,
  groupId: string | undefined,
  repo: MobileWorkspaceRepo | null
) {
  if (!supportsDesktop(props) || client !== props.client || server) {
    return
  }
  if (groupId) {
    return `group:${groupId}`
  }
  return repo && !repo.connectionId && (repo.executionHostId ?? 'local') === 'local'
    ? repo.id
    : undefined
}

export function afterCreate(
  notify: NewWorktreeModalProps['onCreated'],
  client: Client,
  selected: boolean
): NewWorktreeModalProps['onCreated'] {
  return (id, name, warning, host) => {
    if (!selected || !client || host) {
      notify(id, name, warning, host)
      return
    }
    // Creation has already succeeded. A failed handoff must never submit it again.
    void mobileWorkspaceDraft(client, id).then(
      (draft) => {
        if (warning) {
          Alert.alert(
            desktopOption.label,
            [warning.text, warning.setupNeedsNewerHost && createdSetupNeedsNewerHostLine()]
              .filter(Boolean)
              .join(' ')
          )
        }
        notify(id, name, warning, host, draft.id)
      },
      () => {
        notify(id, name, warning, host)
        reportDesktopFailure()
      }
    )
  }
}
