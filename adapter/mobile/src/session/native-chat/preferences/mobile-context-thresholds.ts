import { useQueryClient } from '@tanstack/react-query'
import * as z from 'zod'
import {
  contextThresholds,
  validContextThresholds,
  type ContextThresholds
} from '../../../../../src/shared/native-chat/settings/native-chat-context-warning'
import { settingsRead } from '../../../settings/mobile-settings-read-operations'
import { settingsField } from '../../../settings/mobile-settings-projection'
import { useWorkspaceExecutionHost } from '../../../navigation/workspace-execution-host'
import { defineHostQuery, useHostQuery } from '../../../query/host-query'
import { hostQueryKey } from '../../../query/host-query-key'
import { settingsSignal } from '../../../query/settings-query-signal'
import { useHostSettingsChangeSignal } from '../../../query/settings-change-signal'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'

const key = 'nativeChatContextThresholds'
const input = {}
const query = defineHostQuery({
  family: 'settings.contextThresholds',
  staleTime: 0,
  refetchOnWindowFocus: true,
  signal: settingsSignal([key]),
  fetch: async (client, _target, _input: typeof input) => {
    const result = settingsRead.interpret(await settingsRead.request(client))
    if (!result.accepted) {
      throw new Error('Settings unavailable')
    }
    const value = settingsField(result.value, key)
    return validContextThresholds(value) ? value : null
  }
})
const write = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'settings.update-context-thresholds',
    method: 'settings.update',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'thresholds',
      z.object({
        settings: z.object({
          nativeChatContextThresholds: z
            .object({ warning: z.number(), critical: z.number(), reminderTurns: z.number() })
            .refine(validContextThresholds)
        })
      })
    )
  })
)
export type ContextPreference = {
  limits: ContextThresholds
  save?: (limits: ContextThresholds) => Promise<void>
}
export function useMobileContextThresholds(
  hostId: string,
  client: RpcClient | null,
  enabled: boolean
): ContextPreference {
  const cache = useQueryClient(),
    exec = useWorkspaceExecutionHost() ?? 'local'
  const signalled = useHostSettingsChangeSignal(hostId, client)
  const result = useHostQuery(query, { hostId, client }, { exec }, input, {
    enabled: !!client && !!hostId && enabled,
    staleTime: signalled ? Infinity : undefined
  })
  return {
    limits: contextThresholds(result.data),
    save:
      client && result.data
        ? async (limits) => {
            const response = await write.request(client, { nativeChatContextThresholds: limits })
            const data = write.interpret(response)
            const target = hostQueryKey(hostId, query.family, { exec }, input)
            await cache.cancelQueries({ queryKey: target, exact: true })
            cache.setQueryData(target, data.settings.nativeChatContextThresholds)
            void cache.invalidateQueries({ queryKey: target, exact: true })
          }
        : undefined
  }
}
