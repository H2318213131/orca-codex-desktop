import { isOrcaSessionId } from '../../../../../shared/agent-session/identity/orca-session-address'
import { localWorkspaceIndex } from '../../../../../shared/ai-vault/local-codex-workspaces'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import { codexCollaboration } from '../../../../ai-vault/local-codex-collaboration'
import { latest } from '../../../../ai-vault/local-codex-verified'
import { registerDesktopCoordinator } from '../../../../ai-vault/local-codex-mail'
import { localAgentAccess } from '../../../agent-conversations/desktop-codex-agent'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RpcRequest } from '../../core'
import type { OrchestrationRequestRoute } from './orchestration-session-caller'

function refused() {
  return new OrchestrationError(
    'consumer_fenced',
    'Enable local collaboration in this Orca chat and run the command directly from its active Codex Desktop turn.',
    { effectsApplied: false }
  )
}

export async function resolveDesktopCaller(
  runtime: OrcaRuntimeService,
  request: RpcRequest,
  route?: OrchestrationRequestRoute
) {
  const command = request.orchestrationCompatibilityEvidence?.desktopCommand
  if (
    !route ||
    !localAgentAccess(route) ||
    !request.method.startsWith('orchestration.') ||
    !command ||
    typeof command.commandId !== 'string' ||
    !command.commandId ||
    command.commandId.length > 256
  ) {
    throw refused()
  }
  const binding = codexCollaboration.list().find((row) => row.thread === command.threadId)
  if (!binding || !isOrcaSessionId(binding.session)) {
    throw refused()
  }
  const ps = await runtime.getWorktreePs(10_000, true, false, undefined, {
    includeSidebarHidden: true
  })
  const workspace = localWorkspaceIndex(ps.worktrees.filter((row) => !row.isArchived)).get(
    normalizeRuntimePathForComparison(binding.cwd)
  )
  // No workspace means 'current' cannot choose placement. Explicit worker targets still work.
  const workspaceId = workspace?.worktreeId ?? 'desktop-codex-no-workspace'
  try {
    await codexCollaboration.read(binding, async (call, { status }) => {
      if (status.type !== 'active') {
        throw refused()
      }
      const turn = await latest(call, binding.thread)
      if (
        turn.status !== 'inProgress' ||
        (
          await call('activeCommand', {
            threadId: binding.thread,
            turnId: turn.id,
            commandId: command.commandId
          })
        ).active !== true
      ) {
        throw refused()
      }
    })
  } catch {
    throw refused()
  }
  if (
    request.method === 'orchestration.approvalAnswer' ||
    request.method === 'orchestration.reset'
  ) {
    throw new OrchestrationError('consumer_fenced', 'This operation requires a human in Orca.', {
      effectsApplied: false
    })
  }
  if (request.method === 'orchestration.runUse') {
    const params = request.params
    const id = params && typeof params === 'object' && 'id' in params ? params.id : null
    if (
      typeof id !== 'string' ||
      runtime.getOrchestrationDb().getRun(id)?.coordinator_orca_session_id !== binding.session
    ) {
      throw new OrchestrationError(
        'consumer_fenced',
        'Only select a Run owned by this collaboration grant.',
        { effectsApplied: false }
      )
    }
  }
  if (request.method === 'orchestration.workerStart') {
    const params = request.params
    if (
      !params ||
      typeof params !== 'object' ||
      !('agent' in params) ||
      params.agent !== 'claude' ||
      ('terminal' in params && params.terminal !== undefined)
    ) {
      throw new OrchestrationError(
        'invalid_argument',
        'Codex Desktop coordinates Claude workers. Use --agent claude.',
        { effectsApplied: false }
      )
    }
  }
  registerDesktopCoordinator(
    binding,
    () => runtime.requireStore().getSettings().nativeChatContextThresholds
  )
  return { sessionId: binding.session, workspaceId }
}
