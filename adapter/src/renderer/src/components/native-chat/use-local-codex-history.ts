import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type {
  LocalCodexHistoryApi,
  LocalCodexPage,
  CodexOutlineEntry
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import {
  mergeCodexPage,
  prependCodexPage,
  observeCodexPage
} from '../../../../shared/ai-vault/local-codex-observer'
import { setBoundedScopeCacheEntry } from '../../../../shared/native-chat/input/composer/native-chat-scope-cache'
import { emptyDraft } from '../../../../shared/ai-vault/local-codex-draft'
import type { NativeChatOlderPageResult } from './viewport/history/native-chat-pagination'

type Index = { anchor: string; entries: CodexOutlineEntry[]; before: number | null }
type Saved = { scope: string; page: LocalCodexPage; index?: Index; size: number; expires: number }
const recent = new Map<string, Saved>()
const maxSize = 32 * 1024 * 1024
function remember(id: string, scope: string, page: LocalCodexPage, index?: Index) {
  const size = JSON.stringify([page, index]).length * 2
  if (size > maxSize) {
    return
  }
  const expires = Date.now() + 300000
  setBoundedScopeCacheEntry(recent, id, { scope, page, index, size, expires }, 6)
  let total = 0
  for (const [key, value] of [...recent].toReversed()) {
    if (total + value.size > maxSize) {
      recent.delete(key)
    } else {
      total += value.size
    }
  }
  setTimeout(() => {
    if (recent.get(id)?.expires === expires) {
      recent.delete(id)
    }
  }, 300000)
}

export function useLocalCodexHistory(
  api: LocalCodexHistoryApi,
  id: string,
  draft: boolean,
  reload: boolean
) {
  const [page, setPage] = useState<LocalCodexPage | undefined>(() =>
    draft ? emptyDraft() : undefined
  )
  const [index, setIndex] = useState<Index>()
  const [scope, setScope] = useState('')
  const [failed, setFailed] = useState(false)
  const [paging, setPaging] = useState(false)
  const pending = useRef(false)
  const generation = useRef(0)
  const save = useEffectEvent((verified: string) => {
    if (verified && page) {
      remember(id, verified, page, index)
    }
  })
  useEffect(() => {
    if (draft) {
      return
    }
    let active = true,
      stop: (() => void) | undefined,
      verified = ''
    const saved = reload ? undefined : recent.get(id)
    function invalidateReads() {
      generation.current++
    }
    function clear() {
      invalidateReads()
      verified = ''
      recent.delete(id)
      setScope('')
      setIndex(undefined)
      setPage(undefined)
      setFailed(true)
    }
    async function begin() {
      const access = await api.historyWindow?.(id).catch(() => null)
      if (!active) {
        return
      }
      recent.delete(id)
      verified = access?.scope ?? ''
      setScope(verified)
      const restored =
        verified && saved?.scope === verified && saved.expires > Date.now() ? saved : undefined
      if (restored) {
        setPage(restored.page)
        setIndex(restored.index)
      }
      stop = observeCodexPage(2000, {
        watch: api.manage ? (version) => api.manage!({ kind: 'watch', id, version }) : undefined,
        onStreams: (streams) => setPage((old) => (old ? { ...old, streams } : old)),
        initialPage: restored?.page,
        readOlder: (cursor) => api.read(id, cursor),
        paging: () => pending.current,
        read: async (revision) => {
          if (!verified && api.historyWindow) {
            const check = await api.historyWindow(id)
            if (active) {
              verified = check.scope
              setScope(verified)
            }
          }
          return revision ? api.sync(id, revision) : { page: await api.read(id) }
        },
        apply: ({ page: next, activity }) => {
          if (next) {
            setPage((previous) => mergeCodexPage(previous, next))
          } else if (activity) {
            setPage((previous) => (previous ? { ...previous, activity } : previous))
          }
          setFailed(false)
        },
        clear
      })
    }
    void begin()
    return () => {
      active = false
      invalidateReads()
      stop?.()
      save(verified)
    }
  }, [api, id, draft, reload])

  const cursor = page?.older
  const keys = page?.itemIds ?? page?.messages.map((m) => m.id)
  const hasCursor = !!cursor
  const covered = !!index && !!keys?.includes(index.anchor)
  const anchor = covered ? index.anchor : keys?.[0]
  const before = covered ? index.before : cursor?.before
  useEffect(() => {
    if (!api.historyWindow || !scope || !hasCursor || !anchor || !before) {
      return
    }
    let active = true
    const read = api.historyWindow
    const timer = setTimeout(() => {
      void read(id, before)
        .then((result) => {
          if (!active || result.scope !== scope) {
            return
          }
          setIndex((old) => {
            const tail = old?.anchor === anchor ? old.entries : []
            const ids = new Set(tail.map((entry) => entry.id))
            const entries = [...result.entries.filter((entry) => !ids.has(entry.id)), ...tail]
            return { anchor, entries, before: result.before }
          })
        })
        .catch(() => {})
    }, 60)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [api, id, scope, hasCursor, anchor, before])
  const loadEarlier = useCallback(async (): Promise<NativeChatOlderPageResult> => {
    if (!cursor) {
      return 'exhausted'
    }
    if (pending.current) {
      return 'superseded'
    }
    const epoch = generation.current
    pending.current = true
    setPaging(true)
    try {
      const older = await api.read(id, cursor)
      if (epoch !== generation.current) {
        return 'superseded'
      }
      setPage((current) => prependCodexPage(current, older, cursor.before))
      return 'applied'
    } catch {
      return 'failed'
    } finally {
      pending.current = false
      setPaging(false)
    }
  }, [api, id, cursor])
  const empty = page?.messages.length === 0
  useEffect(() => {
    if (empty && hasCursor) {
      void loadEarlier()
    }
  }, [empty, hasCursor, loadEarlier])
  return {
    page,
    setPage,
    failed,
    paging,
    loadEarlier,
    railOutline: cursor && covered ? index.entries : null
  }
}
