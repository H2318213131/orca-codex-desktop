import { expect, it } from 'vitest'
import { CodexAccountService } from './service'
import { CodexRuntimeHomeService } from './runtime-home-service'
import { spawnCodexAppServerConnection } from '../codex/app-server/codex-app-server-connection'
import { fetchCodexRateLimits } from '../rate-limits/providers/codex/codex-fetcher'

it('refuses stale host requests before consulting the store, credentials or launcher', async () => {
  const home = new CodexRuntimeHomeService()
  const accounts = new CodexAccountService(undefined, undefined, home)
  expect(await accounts.listAccounts()).toEqual({ accounts: [], activeAccountId: null })
  expect(home.getHostCodexHomePathsForSessionDiscovery()).toEqual([])
  await expect(accounts.addAccount()).rejects.toThrow('read-only')
  await expect(accounts.selectAccount(null)).rejects.toThrow('read-only')
  expect(() => home.prepareForCodexLaunch()).toThrow('cannot launch')
  await expect(
    spawnCodexAppServerConnection({ command: 'codex', args: ['app-server'] }, {}, () => {
      throw new Error('unexpected spawn')
    })
  ).rejects.toThrow('execution is disabled')
  expect((await fetchCodexRateLimits()).status).toBe('unavailable')
})
