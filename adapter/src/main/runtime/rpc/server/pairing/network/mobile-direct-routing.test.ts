import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type * as Os from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { removeTreeSync } from '../../../../../../shared/file-write/windows-transient-lock-removal'
import { DeviceRegistry } from '../device-registry'
import { allowPhoneRelay, applyPendingPhoneRelay, phoneRoute } from './paired-phone-routing'
import { createPairingDirectEndpointsReader } from './pairing-direct-endpoints'

const network = vi.hoisted(() => ({ wifi: '192.168.1.8' }))
vi.mock('node:os', async (original) => ({
  ...(await original<typeof Os>()),
  networkInterfaces: () => ({
    WiFi: [{ family: 'IPv4', address: network.wifi, internal: false }],
    vmnet1: [{ family: 'IPv4', address: '192.168.88.1', internal: false }]
  })
}))

it('replaces a departed Wi-Fi address even when saved, without sending URL secrets or loopback', async () => {
  const addresses = [
    '192.168.1.8',
    'Laptop.local',
    'laptop.local',
    '10.3.5.6:8888',
    '[::1]',
    '127.0.0.2',
    '169.254.1.2',
    'ws://example.org/token?secret=123',
    'user@host'
  ]
  const runtime = {
    requireStore: () => ({ getSettings: () => ({ mobileDirectFallbackAddresses: addresses }) })
  }
  const read = createPairingDirectEndpointsReader(() => 'ws://0.0.0.0:6768')
  const old = 'ws://192.168.1.8:6768'
  expect(await read(runtime)).toEqual([
    old,
    'ws://laptop.local:6768',
    'ws://10.3.5.6:8888',
    'ws://192.168.88.1:6768'
  ])
  network.wifi = '10.0.0.4'
  const endpoints = await read(runtime)
  expect(endpoints).not.toContain(old)
  expect(endpoints[0]).toBe('ws://10.0.0.4:6768')
  expect(endpoints).toContain('ws://laptop.local:6768')
  expect(await read()).not.toContain('ws://laptop.local:6768')
  expect(await createPairingDirectEndpointsReader(() => 'ws://127.0.0.1:6768')(runtime)).toEqual([])
  network.wifi = '192.168.1.8'
  expect((await read(runtime))[0]).toBe(old)
})

it('upgrades only the approved installation and waits for its Relay binding', () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-network-phone-'))
  try {
    const registry = new DeviceRegistry(dir)
    const parent = registry.addDevice('phone', 'mobile')
    registry.setMobilePairingConnectionMode(parent.deviceId, 'local-only')
    registry.updateLastSeen(parent.deviceId)
    const phone = registry.forkDeviceKey(
      parent.deviceId,
      Buffer.alloc(32, 1).toString('base64'),
      'phone'
    )
    const sibling = registry.forkDeviceKey(
      parent.deviceId,
      Buffer.alloc(32, 2).toString('base64'),
      'tablet'
    )
    const fp = createHash('sha256')
      .update(JSON.stringify([phone.deviceId, phone.pairedAt, phone.devicePublicKeyB64]))
      .digest('hex')
    expect(allowPhoneRelay(registry, parent.deviceId)).toBe(false)
    expect(applyPendingPhoneRelay(registry, '0'.repeat(64))).toBe(false)
    expect(applyPendingPhoneRelay(registry, fp)).toBe(true)
    const after = new DeviceRegistry(dir)
    expect(after.getMobilePairingConnectionMode(sibling.deviceId)).toBe('local-only')
    expect(after.getMobilePairingConnectionMode(parent.deviceId)).toBe('local-only')
    expect(after.getMobilePairingConnectionMode(phone.deviceId)).toBe('automatic')
    expect(after.getDevice(phone.deviceId)?.devicePublicKeyB64).toBe(phone.devicePublicKeyB64)
    expect(phoneRoute(after.getDevice(phone.deviceId)!, after.listDevices())).toBe('pending')
    after.setRelayBinding(phone.deviceId, {
      relayHostId: 'host',
      relayDeviceId: phone.deviceId,
      ownerIdentityKey: 'account'
    })
    expect(phoneRoute(after.getDevice(phone.deviceId)!, after.listDevices())).toBe('relay')
    expect(applyPendingPhoneRelay(after, fp)).toBe(false)
  } finally {
    removeTreeSync(dir)
  }
})
