import { afterEach, expect, it, vi } from 'vitest'
import { canReadMobileCodex, codexDownload } from './local-codex-mobile'
afterEach(() => {
  vi.unstubAllEnvs()
})
it('limits local history to an opted-in directly paired personal phone', () => {
  vi.stubEnv('ORCA_LOCAL_CODEX_HISTORY_HOME', 'fixture')
  vi.stubEnv('ORCA_LOCAL_CODEX_CATALOG_READ', '1')
  vi.stubEnv('ORCA_LOCAL_CODEX_MOBILE_READ', '1')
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
    { clientKind: 'runtime' },
    { caller: { kind: 'paired-device', deviceId: 'phone', agent: true } }
  ] satisfies Partial<typeof phone>[]) {
    expect(canReadMobileCodex({ ...phone, ...override })).toBe(false)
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
