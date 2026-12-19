import { basename } from 'node:path'
import {
  AGENT_READ_DEFAULT_LIMIT,
  type AgentConversationRow,
  type AgentReadResult
} from '../../../shared/agent-conversations/agent-conversation-contracts'
import { desktopAgentId } from './desktop-codex-address'
import { codexAgentRow, localWorkspaceIndex } from '../../../shared/ai-vault/local-codex-workspaces'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import type { RuntimeWorktreePsResult } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import { codexCollaboration, type DesktopBinding } from '../../ai-vault/local-codex-collaboration'
import { catalogActivity, lastTurn, projectPage } from '../../ai-vault/local-codex-native-page'
import { verify, settings, directory } from '../../ai-vault/local-codex-verified'
import type { RpcContext } from '../rpc/core'
import { AgentConversationRefusal } from './agent-conversation-refusal'
import { transcriptEntries } from './agent-conversation-read'

export function localAgentAccess(
  ctx: Pick<
    RpcContext,
    'caller' | 'callerScope' | 'pairedDeviceId' | 'pairedDeviceParentId' | 'plugin' | 'clientKind'
  >
) {
  return (
    ctx.caller?.kind === 'local-cli' &&
    (!ctx.callerScope || ctx.callerScope.kind === 'owner') &&
    !ctx.pairedDeviceId &&
    !ctx.pairedDeviceParentId &&
    !ctx.plugin &&
    ctx.clientKind !== 'mobile'
  )
}

export function desktopAgent(ctx: RpcContext, input: string) {
  const id = desktopAgentId(input)
  return id && localAgentAccess(ctx) ? codexCollaboration.get(id) : undefined
}

export function requireDesktopAgent(ctx: RpcContext, input: string) {
  const agent = desktopAgent(ctx, input)
  if (!agent) {
    throw unavailable()
  }
  return agent
}

function unavailable() {
  return new AgentConversationRefusal(
    'agent_unavailable',
    'The Codex Desktop session is unavailable. Check local collaboration in Orca.'
  )
}

async function place(
  binding: DesktopBinding,
  ps: RuntimeWorktreePsResult
): Promise<AgentConversationRow> {
  const index = localWorkspaceIndex(ps.worktrees.filter((row) => !row.isArchived))
  const matched = index.get(normalizeRuntimePathForComparison(binding.cwd))
  const workspace =
    matched &&
    ps.worktrees.find(
      (row) => (row.hostId ?? 'local') === 'local' && row.worktreeId === matched.worktreeId
    )
  return codexCollaboration.read(binding, async (call, { thread, status }) => {
    const turn = await lastTurn(call, binding.thread)
    const updated = typeof thread?.updatedAt === 'number' ? thread.updatedAt * 1000 : 0
    const title = typeof thread?.name === 'string' && thread.name ? thread.name : 'Codex Desktop'
    const activity = catalogActivity(status, turn, updated)
    const row = codexAgentRow({
      id: binding.session,
      title,
      project: binding.cwd,
      updated,
      archived: false,
      activity
    })
    return {
      orcaSessionId: binding.session,
      kind: 'chat',
      agent: 'codex',
      state: row.state,
      hostId: 'local',
      worktreeId: workspace?.worktreeId ?? row.paneKey,
      workspace: workspace?.displayName ?? (basename(binding.cwd) || 'Codex Desktop'),
      ...(workspace?.repo ? { repo: workspace.repo } : {}),
      paneKey: row.paneKey,
      title,
      lastAssistantMessage: null,
      updatedAt: row.updatedAt
    }
  })
}

export async function desktopAgentRows(ctx: RpcContext, ps: RuntimeWorktreePsResult) {
  if (!localAgentAccess(ctx)) {
    return []
  }
  const rows = await Promise.all(
    codexCollaboration.list().map(async (binding) => {
      try {
        return { binding, row: await place(binding, ps) }
      } catch {
        return null
      }
    })
  )
  return rows.flatMap((item) =>
    item && desktopAgent(ctx, item.binding.session) === item.binding ? [item.row] : []
  )
}

export async function showDesktopAgent(ctx: RpcContext, binding: DesktopBinding) {
  try {
    const ps = await ctx.runtime.getWorktreePs(10_000, true, false, undefined, {
      includeSidebarHidden: true
    })
    return {
      orcaSessionId: binding.session,
      kind: 'chat' as const,
      places: [await place(binding, ps)]
    }
  } catch {
    throw unavailable()
  }
}

export async function readDesktopAgent(
  binding: DesktopBinding,
  limit = AGENT_READ_DEFAULT_LIMIT
): Promise<AgentReadResult> {
  try {
    return await codexCollaboration.read(binding, async (call, { status }) => {
      const threadId = binding.thread
      const turn = await lastTurn(call, threadId)
      const items = await call('thread/items/list', {
        threadId,
        sortDirection: 'desc',
        limit: Math.max(60, limit)
      })
      const { page } = projectPage(items, catalogActivity(status, turn, 0), turn)
      const entries = transcriptEntries(page.messages)
      const fresh = await verify(settings().home, threadId, call)
      if (directory(fresh.thread?.cwd) !== binding.cwd) {
        throw unavailable()
      }
      const reply = page.messages.findLast(
        (m) => m.role === 'assistant' && m.blocks.some((b) => b.type === 'text' && b.text.trim())
      )
      const state =
        page.activity.state === 'working'
          ? 'working'
          : page.activity.state === 'done' &&
              reply?.id.startsWith(`${page.latestTurnId}/`) &&
              entries.at(-1)?.kind === 'message'
            ? 'done'
            : undefined
      return {
        orcaSessionId: binding.session,
        kind: 'chat',
        agent: 'codex',
        source: 'chat',
        state,
        entries: entries.slice(-limit),
        limited: page.partial || !!items.nextCursor || entries.length > limit
      }
    })
  } catch {
    throw unavailable()
  }
}
