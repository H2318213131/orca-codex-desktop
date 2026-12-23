import { isLinkLocalAddress } from '../../network/link-local-address'
import { normalizeMobilePairingCustomAddress } from './mobile-pairing-custom-address'

export type MobileDirectSettings = {
  /** Only addresses explicitly shared with paired phones for reconnects. */
  mobileDirectFallbackAddresses?: string[]
}

// Pairing URLs may contain tunnel paths or tokens. Backup hosts are host[:port] only.
export function directFallbackAddress(value: unknown): string | null {
  const address = normalizeMobilePairingCustomAddress(value)
  if (!address || address.includes('://')) {
    return null
  }
  const literal = !address.startsWith('[') && address.split(':').length > 2
  const hostPort = literal ? `[${address}]` : address
  try {
    const url = new URL(`ws://${hostPort}`)
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
    if (
      /^(127\.|0\.|198\.(18|19)\.|localhost$|.*\.localhost$|::1$|::ffff:|ff[0-9a-f]{2}:)/i.test(
        host
      ) ||
      isLinkLocalAddress(host) ||
      (Number(host.split('.')[0]) >= 224 && /^\d+\.\d+\.\d+\.\d+$/.test(host))
    ) {
      return null
    }
    return hostPort.toLowerCase()
  } catch {
    return null
  }
}
