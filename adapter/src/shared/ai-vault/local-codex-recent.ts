import type { LocalCodexThread } from './contracts/local-codex-history'

export const recentRanges = ['5', '10', '20', '50', '24h', '3d', '7d', '30d'] as const
export type RecentRange = (typeof recentRanges)[number]
export const defaultRecentRange: RecentRange = '10'

export function recentRangeLabel(range: RecentRange, zh: boolean) {
  if (range === '24h') {
    return zh ? '最近 24 小时' : 'Last 24 hours'
  }
  if (range.endsWith('d')) {
    const days = Number.parseInt(range, 10)
    return zh ? `最近 ${days} 天` : `Last ${days} days`
  }
  return zh ? `最近 ${range} 条` : `Latest ${range} chats`
}

function lastActivity(thread: LocalCodexThread) {
  return Math.max(thread.updated, thread.activity?.at ?? 0)
}

export function recentCodexThreads(
  threads: readonly LocalCodexThread[],
  range: RecentRange = defaultRecentRange,
  now = Date.now()
) {
  const days = range === '24h' ? 1 : range.endsWith('d') ? Number.parseInt(range, 10) : 0
  const cutoff = days ? now - days * 86400000 : -Infinity
  const rows = threads
    .filter(
      (row) =>
        !row.pinned &&
        !row.archived &&
        !row.access &&
        !row.draftTarget &&
        lastActivity(row) >= cutoff
    )
    .sort((a, b) => lastActivity(b) - lastActivity(a) || a.id.localeCompare(b.id))
  return days ? rows : rows.slice(0, Number(range))
}
