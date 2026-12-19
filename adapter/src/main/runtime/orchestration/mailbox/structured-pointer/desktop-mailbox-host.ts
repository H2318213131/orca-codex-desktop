import {
  desktopCoordinator,
  desktopThresholds,
  watchDesktopMail
} from '../../../../ai-vault/local-codex-mail'
import { desktopAgentId } from '../../../agent-conversations/desktop-codex-address'
import { restoredMailNeedsRunningAgent } from './restored-mail-admission'
import type {
  StructuredMailboxPointerHost,
  StructuredMailOwner
} from './structured-mailbox-pointer-host-contract'
export function withDesktopMailbox(
  host: StructuredMailboxPointerHost,
  owner?: StructuredMailOwner
): StructuredMailboxPointerHost {
  return {
    ...host,
    async observeMail(attempt) {
      if (desktopAgentId(attempt.session_id)) {
        const { observeDesktopMail } =
          await import('../../../agent-conversations/desktop-codex-mail')
        return observeDesktopMail(attempt.session_id, attempt.operation_id)
      }
      return host.observeMail!(attempt)
    },
    watchJournal(id, notify) {
      return desktopCoordinator(id) ? watchDesktopMail(id, notify) : host.watchJournal(id, notify)
    },
    async idle(sessionId) {
      const binding = desktopCoordinator(sessionId)
      if (binding) {
        const { desktopTurnForSend } =
          await import('../../../agent-conversations/desktop-codex-delivery')
        return (await desktopTurnForSend(binding, desktopThresholds(sessionId))).state === 'done'
      }
      return host.idle!(sessionId)
    },
    currentFence(id) {
      return desktopCoordinator(id) ? 0 : host.currentFence(id)
    },
    async send(input) {
      if (desktopAgentId(input.sessionId)) {
        if (input.mailboxHandle && restoredMailNeedsRunningAgent(input.mailboxHandle)) {
          return { kind: 'refused' }
        }
        const { deliverDesktopMail } =
          await import('../../../agent-conversations/desktop-codex-mail')
        return deliverDesktopMail(input, desktopThresholds(input.sessionId), owner)
      }
      return host.send(input)
    }
  }
}
