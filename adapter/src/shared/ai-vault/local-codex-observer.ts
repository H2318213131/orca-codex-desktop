import { mergeNativeChatMessages } from '../native-chat/transcript/streaming/native-chat-merge'
import type { LocalCodexPage } from './contracts/local-codex-history'
type WatchResult = {
  status: string
  version?: string
  streams?: LocalCodexPage['streams']
  incremental?: boolean
}
type Watch = (version?: string) => Promise<WatchResult>
type Streams = NonNullable<WatchResult['streams']>
// Keep a single read in flight. Hidden windows catch up as soon as they become visible.
export function observeHistory(
  interval: number,
  read: (current: () => boolean) => Promise<void>,
  watch?: Watch,
  onStreams?: (streams: Streams, reset?: boolean) => void
) {
  let active = true,
    running = false,
    timer: ReturnType<typeof setTimeout> | undefined
  let dirty = false,
    watching = false,
    retry: ReturnType<typeof setTimeout> | undefined
  const current = () => active
  const tick = async () => {
    if (!active || running) {
      return
    }
    clearTimeout(timer)
    running = true
    dirty = false
    try {
      await read(current)
    } finally {
      running = false
      if (active) {
        timer = setTimeout(
          () => void tick(),
          globalThis.document?.hidden
            ? Math.max(interval, 15000)
            : dirty
              ? 350
              : watching
                ? 5000
                : interval
        )
      }
    }
  }
  const resume = () => {
    if (!globalThis.document?.hidden) {
      void tick()
    }
  }
  let version: string | undefined
  const listen = async () => {
    if (!active || !watch) {
      return
    }
    if (globalThis.document?.hidden) {
      watching = false
      retry = setTimeout(() => void listen(), 2500)
      return
    }
    const event = await watch(version).catch(() => undefined)
    if (!active) {
      return
    }
    const next = event?.status === 'ok' ? event.version : undefined
    watching = !!next
    if (event?.streams && next && next !== version) {
      onStreams?.(event.streams)
    }
    if (!next && version) {
      onStreams?.([], true)
    }
    if (next && next !== version && !dirty && !(event?.incremental && onStreams)) {
      dirty = true
      if (!running) {
        clearTimeout(timer)
        timer = setTimeout(() => void tick(), 350)
      }
    }
    version = next
    retry = setTimeout(() => void listen(), next ? 120 : 30000)
  }
  void listen()
  globalThis.document?.addEventListener('visibilitychange', resume)
  void tick()
  return () => {
    active = false
    clearTimeout(retry)
    clearTimeout(timer)
    globalThis.document?.removeEventListener('visibilitychange', resume)
  }
}

type Update = { page?: LocalCodexPage; activity?: LocalCodexPage['activity'] }
export function observeCodexPage(
  interval: number,
  options: {
    watch?: Watch
    onStreams?: (streams: NonNullable<WatchResult['streams']>) => void
    initialPage?: LocalCodexPage
    readOlder?: (cursor: NonNullable<LocalCodexPage['older']>) => Promise<LocalCodexPage>
    paging: () => boolean
    read: (revision?: string) => Promise<Update>
    apply: (update: Update) => void
    clear: () => void
  }
) {
  let revision = options.initialPage?.revision
  let tail = options.initialPage ? keys(options.initialPage) : []
  let live: Streams = options.initialPage?.streams ?? []
  let retired: Streams = []
  function publish(streams: Streams, reset = false) {
    // Desktop retires an item before the history read carrying its final text returns.
    const missing = (row: Streams[number]) =>
      row.command === undefined &&
      !!row.text &&
      !streams.some((next) => next.turnId === row.turnId && next.itemId === row.itemId)
    retired = reset ? [] : [...retired, ...live].filter(missing).slice(-8)
    live = streams
    options.onStreams?.(retired.length ? [...retired, ...live] : live)
  }
  let expiry: ReturnType<typeof setTimeout> | undefined
  function clear() {
    clearTimeout(expiry)
    expiry = undefined
    revision = undefined
    tail = []
    live = []
    retired = []
    options.clear()
  }
  const stop = observeHistory(
    interval,
    async (current) => {
      if (options.paging()) {
        return
      }
      const requested = revision
      const pending = retired
      try {
        const update = await options.read(requested)
        if (!current() || requested !== revision) {
          return
        }
        if (!update.page && !revision) {
          clear()
          return
        }
        clearTimeout(expiry)
        expiry = undefined
        // A busy turn can advance past the entire last window between reads.
        if (update.page) {
          const newest = keys(update.page)
          if (update.page.appendedFrom === revision && options.readOlder && tail.length) {
            const known = new Set(tail)
            let page = update.page
            for (
              let count = 0;
              page.older && count < 8 && !keys(page).some((id) => known.has(id));
              count++
            ) {
              const cursor = page.older
              const older = await options.readOlder(cursor)
              if (!current() || requested !== revision) {
                return
              }
              page = prependCodexPage(page, older, cursor.before) ?? page
            }
            update.page = page
          }
          tail = newest
        }
        revision = update.page?.revision ?? revision
        options.apply(update)
        if (pending.length && update.page) {
          retired = retired.filter((row) => !pending.includes(row))
          options.onStreams?.([...retired, ...live])
        }
      } catch (error) {
        if (!current()) {
          return
        }
        // Only a verified file changing during a read can retain the last page for two polls.
        if (
          revision &&
          error instanceof Error &&
          /\bLOCAL_CODEX_REFRESH_BUSY\b/.test(error.message)
        ) {
          expiry ??= setTimeout(clear, interval * 3)
        } else {
          clear()
        }
      }
    },
    options.watch,
    options.onStreams ? publish : undefined
  )
  return () => {
    stop()
    clearTimeout(expiry)
  }
}

function keys(page: LocalCodexPage) {
  return page.itemIds ?? page.messages.map((m) => m.id)
}
function ordered(
  page: LocalCodexPage,
  rows: LocalCodexPage['messages'],
  ids: string[]
): LocalCodexPage {
  const messages = mergeNativeChatMessages([], rows).map((message, i) => {
    const position = message.journalPosition
    return !position || position.sequence === i + 1
      ? message
      : { ...message, journalPosition: { ...position, sequence: i + 1 } }
  })
  return { ...page, messages, itemIds: [...new Set(ids)] }
}
export function prependCodexPage(
  current: LocalCodexPage | undefined,
  older: LocalCodexPage,
  before: number
) {
  if (!current || current.older?.before !== before) {
    return current
  }
  const cursor = older.older
  const latest = new Set(keys(current))
  return ordered(
    {
      ...current,
      older: cursor && cursor.before !== before ? { ...cursor, revision: current.revision } : null,
      partial: current.partial || older.partial
    },
    [...older.messages.filter((m) => !latest.has(m.id)), ...current.messages],
    [...keys(older).filter((id) => !latest.has(id)), ...keys(current)]
  )
}
export function mergeCodexPage(
  previous: LocalCodexPage | undefined,
  next: LocalCodexPage
): LocalCodexPage {
  if (
    previous?.streams?.length &&
    previous.latestTurnId === next.latestTurnId &&
    next.activity.lifecycle?.state === 'working'
  ) {
    next = { ...next, streams: previous.streams }
  }
  const fresh = keys(next)
  if (!previous || next.appendedFrom !== previous.revision || !next.older) {
    return ordered(next, next.messages, fresh)
  }
  const prior = keys(previous)
  const overlap = prior.indexOf(fresh[0])
  if (overlap === -1) {
    return ordered(next, next.messages, fresh)
  }
  const prefix = prior.slice(0, overlap)
  const retain = new Set(prefix)
  for (const id of fresh) {
    retain.delete(id)
  }
  return ordered(
    {
      ...next,
      partial: previous.partial || next.partial,
      older: previous.older ? { ...previous.older, revision: next.revision } : null
    },
    [...previous.messages.filter((m) => retain.has(m.id)), ...next.messages],
    [...prefix, ...fresh]
  )
}
