import { afterEach, expect, it, vi } from 'vitest'
import type { LocalCodexPage } from './contracts/local-codex-history'
import { observeCodexPage, mergeCodexPage, prependCodexPage } from './local-codex-observer'
import { questionView } from './local-codex-question-view'
import { liveCodexMessages } from './local-codex-stream'

afterEach(() => {
  vi.useRealTimers()
})
const page: LocalCodexPage = {
  revision: 'first',
  activity: { state: 'working' },
  messages: [],
  deliveries: {},
  older: null,
  partial: false
}
it('holds streamed text through retirement and a racing stale poll, but clears on watch loss', async () => {
  vi.useFakeTimers()
  const stream = { turnId: 'turn', itemId: 'answer', text: 'a full reply', at: 1 }
  const base: LocalCodexPage = {
    ...page,
    latestTurnId: 'turn',
    activity: { state: 'working', lifecycle: { state: 'working', turnId: 'turn', timestamp: 1 } },
    messages: [
      {
        id: 'turn/answer',
        source: 'transcript',
        role: 'assistant',
        timestamp: 1,
        blocks: [{ type: 'text', text: 'a' }]
      }
    ]
  }
  let shown = base
  let version = 'a'
  let final = false
  const text = () => liveCodexMessages(shown)[0]?.blocks[0]
  const stop = observeCodexPage(2000, {
    initialPage: base,
    paging: () => false,
    watch: async () =>
      version === 'lost'
        ? { status: 'unavailable' }
        : {
            status: 'ok',
            version,
            streams: version === 'a' ? [stream] : [],
            incremental: version === 'a'
          },
    onStreams: (streams) => {
      shown = { ...shown, streams }
    },
    read: async () => {
      const next = final
        ? {
            ...base,
            revision: 'third',
            messages: base.messages.map((m) => ({
              ...m,
              blocks: [{ type: 'text' as const, text: 'a full reply.' }]
            }))
          }
        : base
      await new Promise((resolve) => setTimeout(resolve, 200))
      return { page: next }
    },
    apply: ({ page: next }) => {
      if (next) {
        shown = mergeCodexPage(shown, next)
      }
    },
    clear: () => {
      throw new Error('unexpected clear')
    }
  })
  try {
    await vi.advanceTimersByTimeAsync(5)
    version = 'b'
    final = true
    await vi.advanceTimersByTimeAsync(360)
    expect(text()).toMatchObject({ text: 'a full reply' })
    await vi.advanceTimersByTimeAsync(500)
    expect(text()).toMatchObject({ text: 'a full reply.' })
    expect(shown.streams).toEqual([])
    version = 'a'
    await vi.advanceTimersByTimeAsync(140)
    expect(shown.streams).toHaveLength(1)
    version = 'lost'
    await vi.advanceTimersByTimeAsync(140)
    expect(shown.streams).toEqual([])
  } finally {
    stop()
  }
})

it('keeps a verified page across a racing append, expires repeated contention and clears on denial', async () => {
  vi.useFakeTimers()
  let failure = ''
  let visible = false
  const revisions: (string | undefined)[] = []
  const stop = observeCodexPage(1000, {
    paging: () => false,
    read: async (revision) => {
      revisions.push(revision)
      if (failure) {
        throw new Error(failure)
      }
      return revision ? { activity: page.activity } : { page }
    },
    apply: () => {
      visible = true
    },
    clear: () => {
      visible = false
    }
  })
  try {
    await vi.advanceTimersByTimeAsync(0)
    failure = 'IPC: LOCAL_CODEX_REFRESH_BUSY'
    await vi.advanceTimersByTimeAsync(1000)
    expect(visible).toBe(true)
    failure = ''
    await vi.advanceTimersByTimeAsync(1000)
    expect(revisions).toEqual([undefined, 'first', 'first'])
    failure = 'permission denied'
    await vi.advanceTimersByTimeAsync(1000)
    expect(visible).toBe(false)
    failure = ''
    await vi.advanceTimersByTimeAsync(1000)
    expect(revisions.at(-1)).toBeUndefined()
    failure = 'LOCAL_CODEX_REFRESH_BUSY'
    await vi.advanceTimersByTimeAsync(4000)
    expect(visible).toBe(false)
  } finally {
    stop()
  }
})
it('promotes only the displayed queue revision, once, without replaying its preview text', async () => {
  const row = { messageId: 'item', text: 'truncated preview', turnId: 'turn', revision: 'version' }
  const model = questionView(
    { current: async () => ({ card: null, queue: [row] }), answer: async () => 'offline' },
    'thread'
  )
  const stop = model.subscribe(() => {})
  try {
    await Promise.resolve()
    const sent: unknown[] = []
    const promote = (revision: string) =>
      model.promote({ ...row, revision }, async (id, _request, text, action) => {
        sent.push({ id, text, action })
        return 'unknown'
      })
    expect(await promote('stale')).toBe('unavailable')
    await Promise.all([promote('version'), promote('version')])
    expect(model.canPromote(row)).toBe(false)
    expect(sent).toEqual([
      {
        id: 'thread',
        text: '',
        action: { mode: 'promote', turnId: 'turn', messageId: 'item', revision: 'version' }
      }
    ])
  } finally {
    stop()
  }
})
function batch(ids: string[], before: number | null, revision = 'first'): LocalCodexPage {
  return {
    ...page,
    revision,
    itemIds: ids,
    older: before ? { before, revision } : null,
    messages: ids.map((id, i) => ({
      id,
      role: 'user',
      timestamp: i,
      source: 'transcript',
      blocks: [{ type: 'text', text: revision }],
      journalPosition: { sequence: i + 1, index: 0 }
    }))
  }
}
it('deduplicates overlapping pages, keeps the latest version, and rebases a racing older read', () => {
  const current = batch(['b', 'c'], 2)
  const next = { ...batch(['c', 'd'], 3, 'second'), appendedFrom: 'first' }
  const merged = mergeCodexPage(current, next)
  const result = prependCodexPage(merged, batch(['a', 'b'], 1), 2)!
  expect(result.messages.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd'])
  expect(result.messages.map((m) => m.journalPosition?.sequence)).toEqual([1, 2, 3, 4])
  expect(result.messages[2].blocks).toEqual([{ type: 'text', text: 'second' }])
  expect(result.older).toEqual({ before: 1, revision: 'second' })
  expect(prependCodexPage(result, current, 2)).toBe(result)
})
it('bridges a full window of new activity before joining it to an already loaded prefix', async () => {
  vi.useFakeTimers()
  let shown = batch(['a', 'b'], null)
  const stop = observeCodexPage(2000, {
    initialPage: shown,
    paging: () => false,
    read: async () => ({ page: { ...batch(['e', 'f'], 4, 'second'), appendedFrom: 'first' } }),
    readOlder: async () => batch(['b', 'c', 'd'], 1, 'second'),
    apply: ({ page }) => {
      if (page) {
        shown = mergeCodexPage(shown, page)
      }
    },
    clear: () => {
      throw new Error('unexpected clear')
    }
  })
  await vi.advanceTimersByTimeAsync(1)
  stop()
  expect(shown.messages.map((m) => m.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  expect(shown.older).toBeNull()
})
