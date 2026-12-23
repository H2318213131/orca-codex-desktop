import { createHash } from 'node:crypto'
import type { DeviceRegistry } from '../device-registry'
import { isPairedMobileDevice, isSupersededMobileTokenRow, type DeviceEntry } from '../device-entry'

export function phoneRoute(device: DeviceEntry, all: readonly DeviceEntry[]) {
  if (
    !isPairedMobileDevice(device) ||
    device.parentDeviceId ||
    device.ephemeral ||
    (!device.credentialKind && device.name.startsWith('轻聊-')) ||
    device.createdByDeviceId ||
    isSupersededMobileTokenRow(device, all)
  ) {
    return undefined
  }
  if (device.mobilePairingConnectionMode === 'local-only') {
    return 'lan' as const
  }
  const binding =
    device.relayBinding ?? all.find((d) => d.deviceId === device.forkedFrom)?.relayBinding
  return binding && binding.inviteExpiresAt === undefined
    ? ('relay' as const)
    : ('pending' as const)
}

export function allowPhoneRelay(registry: DeviceRegistry, deviceId: string) {
  const all = registry.listDevices({ fresh: true })
  const row = all.find((d) => d.deviceId === deviceId)
  if (
    !registry.isReadable() ||
    !row ||
    phoneRoute(row, all) !== 'lan' ||
    row.ticket ||
    row.relayBinding
  ) {
    return false
  }
  return (
    registry.setMobilePairingConnectionMode(row.deviceId, 'automatic') &&
    registry.getDevice(row.deviceId)?.mobilePairingConnectionMode === 'automatic'
  )
}

export function applyPendingPhoneRelay(registry: DeviceRegistry, fingerprint: string) {
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) {
    return false
  }
  const target = registry.listDevices({ fresh: true }).find(
    (d) =>
      d.credentialKind === 'device-key' &&
      d.devicePublicKeyB64 &&
      createHash('sha256')
        .update(JSON.stringify([d.deviceId, d.pairedAt, d.devicePublicKeyB64]))
        .digest('hex') === fingerprint
  )
  return !!target && allowPhoneRelay(registry, target.deviceId)
}
