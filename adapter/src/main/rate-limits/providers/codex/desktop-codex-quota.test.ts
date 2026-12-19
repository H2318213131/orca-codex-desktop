import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { invokeDesktop } from '../../../ai-vault/local-codex-page'
import { codexQuotaLines } from '../../../../shared/agent-usage/rate-limits/desktop-codex-quota'
import { fetchCodexRateLimits, projectDesktopQuota } from './codex-fetcher'

it('keeps weekly-only limits, separate model pools and expiry, without identity or redemption data', async () => {
  const weekly = {
    limitId: 'codex',
    planType: 'plus',
    primary: { windowDurationMins: 10080, usedPercent: 24, resetsAt: 1800000000 },
    credits: { hasCredits: true, balance: '3' }
  }
  const raw = {
    accountId: 'private-account',
    ordinaryUsageAllowed: true,
    rateLimits: weekly,
    rateLimitsByLimitId: {
      codex: weekly,
      extra: {
        limitName: 'Extra',
        primary: { windowDurationMins: 300, usedPercent: 42 },
        spendControlReached: true
      }
    },
    rateLimitResetCredits: {
      availableCount: 1,
      credits: [{ id: 'private-credit', status: 'available', expiresAt: 1800000000 }]
    }
  }
  const invoke = runInNewContext(`(${invokeDesktop})`)
  const result = await invoke(
    {
      client: {
        sendRequest: async (method: string) => (method === 'account/rateLimits/read' ? raw : null)
      }
    },
    'desktopQuota',
    {}
  )
  expect(JSON.stringify(result)).not.toContain('private-')
  const limits = projectDesktopQuota(result)
  expect(limits.session).toBeNull()
  expect(limits.weekly).toMatchObject({ usedPercent: 24, resetsAt: 1800000000000 })
  expect(limits.extraUsage?.balance).toBe(3)
  expect(limits.rateLimitResetCredits).toBeUndefined()
  const lines = codexQuotaLines(limits.desktopCodexQuota!, 'en')
  expect(lines.filter((line) => line.includes('76% left'))).toHaveLength(1)
  expect(lines).toContain('Extra')
  expect(lines.some((line) => line.includes('58% left'))).toBe(true)
  expect(lines.some((line) => line.includes('Expires'))).toBe(true)
})
it('never attributes Desktop usage to another home or a saved account', async () => {
  expect((await fetchCodexRateLimits({ codexHomePath: 'other' })).status).toBe('unavailable')
  expect((await fetchCodexRateLimits({ backendUsageOnly: true })).status).toBe('unavailable')
})
