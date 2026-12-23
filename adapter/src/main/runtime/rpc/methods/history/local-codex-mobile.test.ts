import { afterEach, expect, it, vi } from 'vitest'
import { canReadMobileCodex, codexDownload, manageMobileCodex } from './local-codex-mobile'
import { desktopAction } from '../../../../../shared/ai-vault/contracts/local-codex-actions'
afterEach(() => {
  vi.unstubAllEnvs()
})
it('limits local history and Skydive to an opted-in directly paired personal phone', async () => {
  vi.stubEnv('ORCA_LOCAL_CODEX_HISTORY_HOME', 'fixture')
  vi.stubEnv('ORCA_LOCAL_CODEX_CATALOG_READ', '1')
  vi.stubEnv('ORCA_LOCAL_CODEX_MOBILE_READ', '1')
  vi.stubEnv('ORCA_LOCAL_CODEX_MOBILE_SEND', '1')
  const phone: Parameters<typeof canReadMobileCodex>[0] = {
    clientKind: 'mobile',
    callerScope: { kind: 'mobile' },
    pairedDeviceId: 'phone',
    caller: { kind: 'paired-device', deviceId: 'phone' }
  }
  expect(canReadMobileCodex(phone)).toBe(true)
  for (const override of [
    { callerScope: undefined },
    { callerScope: { kind: 'owner' } },
    { callerScope: { kind: 'runtime-paired', grants: [] } },
    { callerScope: { kind: 'bot-share', botId: 'b', accountId: 'a', workspaceTier: true } },
    { callerScope: { kind: 'mobile', delegated: true } },
    { pairedDeviceParentId: 'parent' },
    { pairedDeviceId: undefined },
    { pairedDeviceId: 'other' },
    { plugin: { key: 'fixture', name: 'plugin' } },
    { clientKind: 'runtime' },
    { caller: { kind: 'paired-device', deviceId: 'phone', agent: true } }
  ] satisfies Partial<typeof phone>[]) {
    expect(canReadMobileCodex({ ...phone, ...override })).toBe(false)
    await expect(
      manageMobileCodex(
        { kind: 'skydive', command: { op: 'status' } },
        {
          ...phone,
          ...override,
          get runtime(): never {
            throw new Error('Denied callers cannot reach the runtime')
          }
        }
      )
    ).rejects.toMatchObject({ code: 'forbidden' })
    expect(() =>
      codexDownload(
        { worktree: 'id:local-codex:one', relativePath: 'sample.md' },
        { ...phone, ...override }
      )
    ).toThrow('path_not_found')
  }
  vi.stubEnv('ORCA_LOCAL_CODEX_MOBILE_READ', undefined)
  expect(canReadMobileCodex(phone)).toBe(false)
})

it('rejects arbitrary window, key and command targets in Skydive requests', () => {
  const request = '00000000-0000-4000-8000-000000000001'
  const allowed = (command: unknown) =>
    desktopAction.safeParse({ kind: 'skydive', command }).success
  const send = { request, op: 'send', text: '你好' }
  expect(allowed(send)).toBe(true)
  for (const extra of [
    { text: ' ' },
    { text: 'a'.repeat(4001) },
    { target: 'other' },
    { key: 'Enter' },
    { op: 'execute' },
    { request: undefined }
  ]) {
    expect(allowed({ ...send, ...extra })).toBe(false)
  }
  expect(allowed({ op: 'continue', request, text: 'anything' })).toBe(false)
})
