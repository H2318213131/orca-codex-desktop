import * as z from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { sshActiveKey } from '../../../../shared/worktree/ssh-active-workspace'
import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsResult
} from '../../../../shared/worktree/catalog/runtime-worktree-contracts'
import type {
  MobileRelayHost,
  MobileRelayServerWorktreeRow
} from '../../../../shared/remote-runtime/relay/mobile-relay-hosts-contract'
import type { RpcContext } from '../core'
import { capableRelayPhone } from '../methods/pairing/mobile-relay-phone-reader'
import { mobileActiveWorktree } from './mobile-active-worktree'

const activeAgent = lazyZodSchema(() =>
  z.object({
    paneKey: z.string().min(1),
    state: z.enum(['working', 'blocked', 'waiting']),
    agentType: z.string().nullable(),
    conversationName: z.string().optional(),
    displayName: z.string().nullable().optional(),
    taskTitle: z.string().nullable().optional(),
    activity: z
      .object({ listed: z.boolean(), title: z.string().optional(), status: z.string().optional() })
      .optional(),
    interrupted: z.boolean(),
    stateStartedAt: z.number(),
    updatedAt: z.number(),
    workingMode: z.literal('monitoring').optional(),
    hasLivePty: z.literal(true).optional(),
    structuredHostOwned: z.literal(true).optional(),
    restoredUnconfirmed: z.boolean().optional()
  })
)

export function sshActiveWorkspace(host: MobileRelayHost, row: MobileRelayServerWorktreeRow) {
  if (
    row.hostId !== host.hostId ||
    row.isArchived !== false ||
    row.removing === true ||
    typeof row.worktreeId !== 'string' ||
    !row.worktreeId ||
    !Array.isArray(row.agents)
  ) {
    return null
  }
  const agents: RuntimeWorktreeAgentRow[] = []
  for (const item of row.agents) {
    const agent = activeAgent.safeParse(item).data
    if (
      !agent ||
      agent.interrupted ||
      agent.restoredUnconfirmed ||
      agent.activity?.listed === false ||
      (agent.activity?.status &&
        !['working', 'monitoring', 'waiting', 'blocked'].includes(agent.activity.status))
    ) {
      continue
    }
    agents.push({
      paneKey: sshActiveKey(host.hostId, agent.paneKey),
      parentPaneKey: null,
      state: agent.state,
      workingMode: agent.workingMode,
      agentType: agent.agentType,
      conversationName: agent.activity?.title || agent.conversationName,
      displayName: agent.displayName ?? null,
      taskTitle: agent.taskTitle ?? null,
      prompt: '',
      lastAssistantMessage: null,
      toolName: null,
      toolInput: null,
      interrupted: false,
      stateStartedAt: agent.stateStartedAt,
      updatedAt: agent.updatedAt,
      hasLivePty: agent.hasLivePty,
      structuredHostOwned: agent.structuredHostOwned
    })
  }
  if (!agents.length) {
    return null
  }
  const label =
    typeof row.displayName === 'string' && row.displayName
      ? `${host.label} · ${row.displayName}`
      : host.label
  return mobileActiveWorktree(sshActiveKey(host.hostId, row.worktreeId), label, agents)
}

export async function withActiveSsh(
  result: RuntimeWorktreePsResult,
  limit: number,
  ctx: RpcContext
): Promise<RuntimeWorktreePsResult> {
  const catalog = ctx.mobileRelayHosts
  if (
    !catalog ||
    ctx.clientKind !== 'mobile' ||
    ctx.callerScope?.kind !== 'mobile' ||
    ctx.callerScope.delegated ||
    ctx.pairedDeviceParentId ||
    ctx.plugin ||
    !ctx.pairedDeviceId ||
    ctx.caller?.kind !== 'paired-device' ||
    ctx.caller.deviceId !== ctx.pairedDeviceId ||
    ctx.caller.agent ||
    result.worktrees.length >= limit
  ) {
    return result
  }
  const list = await Promise.resolve(catalog.list(capableRelayPhone(ctx, 'relay-host-list'))).catch(
    () => null
  )
  const hosts = list?.hosts.filter(
    (host) =>
      host.managedOverSsh &&
      !host.wsl &&
      host.relay === 'ready' &&
      host.health === 'available' &&
      host.rowChanges
  )
  if (!hosts?.length) {
    return result
  }
  const groups = (
    await Promise.all(
      hosts.map(async (host) => {
        const reader = capableRelayPhone(ctx, `relay-host-rows:${host.hostId}`)
        const reply = await catalog
          .worktrees(host.hostId, reader, { coarseActivity: true, liveOnly: true })
          .catch(() => null)
        return (reply?.worktrees ?? []).flatMap((row) => sshActiveWorkspace(host, row) ?? [])
      })
    )
  ).flat()
  if (!groups.length) {
    return result
  }
  const added = groups.slice(0, limit - result.worktrees.length)
  return {
    ...result,
    worktrees: [...result.worktrees, ...added],
    totalCount: result.totalCount + groups.length,
    truncated: result.truncated || added.length < groups.length
  }
}
