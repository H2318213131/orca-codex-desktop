import { afterEach, expect, it, vi } from 'vitest'
import { PushDispatcher } from './push-dispatcher'
import { PushGatewayClient } from './push-gateway-client'
import { createPushHostKeypair } from './push-host-challenge-fixtures'
import { sendMobilePushTestNotification } from './push-test-result'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function setup(retryAfter?: string) {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const requests: number[] = []
  const start = Date.now()
  const client = new PushGatewayClient({
    gatewayUrl: 'https://push.onorca.dev',
    keypair: createPushHostKeypair(),
    fetch: async () => {
      requests.push(Date.now() - start)
      return new Response(null, {
        status: 429,
        headers: retryAfter ? { 'Retry-After': retryAfter } : {}
      })
    }
  })
  const registration = {
    registrationId: 'phone',
    expiresAt: start + 600_000,
    filter: { onlyWhenDesktopAway: false }
  }
  const devices = [{ deviceId: 'test', pushRegistration: registration }]
  const dispatcher = new PushDispatcher({
    client,
    registry: { listDevices: () => devices, setPushRegistration: () => true }
  })
  const delivery = { notificationId: 'notice', notificationEpoch: 'epoch', notificationSeq: 1 }
  const send = () =>
    dispatcher.enqueue({
      type: 'notification',
      source: 'terminal-bell',
      title: 'Test',
      body: 'Bell',
      ...delivery
    })
  return { requests, client, registration, devices, dispatcher, delivery, send }
}

it('the one retry reaches the gateway after its handshake cooldown, even for a cached refusal', async () => {
  const { requests, client, registration, send } = setup('90')
  const result = await sendMobilePushTestNotification({
    client,
    registration,
    isMobile: true,
    active: true
  })
  expect(result).toEqual({ accepted: false, reason: 'rate_limited' })
  await vi.advanceTimersByTimeAsync(15_000)
  send()
  await vi.advanceTimersByTimeAsync(74_999)
  expect(requests).toEqual([0])
  await vi.advanceTimersByTimeAsync(180_000)
  expect(requests).toEqual([0, 90_000])
})

it.each(['dismiss', 'expired', 'unpaired', 'stop'] as const)(
  'does not replay a delayed alert after %s',
  async (reason) => {
    const { client, dispatcher, devices, delivery, send } = setup(
      reason === 'expired' ? '310' : undefined
    )
    send()
    await vi.advanceTimersByTimeAsync(1_000)
    const delivered: string[] = []
    vi.spyOn(client, 'send').mockImplementation(async ({ notification }) => {
      delivered.push(notification.kind ?? 'alert')
      return { ok: true, results: [{ registrationId: 'phone', status: 'queued' }] }
    })
    if (reason === 'dismiss') {
      dispatcher.enqueue({ type: 'dismiss', ...delivery })
    } else if (reason === 'unpaired') {
      devices.length = 0
    } else if (reason === 'stop') {
      dispatcher.stop()
    }
    await vi.advanceTimersByTimeAsync(360_000)
    expect(delivered).toEqual(reason === 'dismiss' ? ['dismiss'] : [])
  }
)
