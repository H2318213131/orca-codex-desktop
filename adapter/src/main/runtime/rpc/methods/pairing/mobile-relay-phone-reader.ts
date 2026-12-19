import type { RpcContext } from '../../core'
import { MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/relay/mobile-desktop-relay-contract'
import type { RelayPhoneReader } from '../../../mobile-desktop-relay/mobile-relay-host-rows-announcer'

// Holds a watch for this phone until it disconnects; a phone that can't hear the events costs none.
export function capableRelayPhone(ctx: RpcContext, key: string): RelayPhoneReader | undefined {
  const { connectionId, runtime } = ctx
  return connectionId &&
    ctx.clientCapabilities?.includes(MOBILE_RELAY_HOST_ROWS_CHANGED_EVENT_RUNTIME_CAPABILITY)
    ? {
        connectionId,
        // A phone that left while the read awaited is already cleaned up, so it releases now.
        onClose: (release) =>
          ctx.signal?.aborted
            ? release()
            : runtime.registerSubscriptionCleanup(`${key}:${connectionId}`, release, connectionId)
      }
    : undefined
}
