import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useIntlLocale } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { playDesktopNotificationSound } from '@/lib/notifications/desktop-notification-sound'
import type {
  LocalCodexHistoryApi,
  LocalCodexList,
  LocalCodexThread
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import { noticeLabel } from '../../../../shared/ai-vault/local-codex-notices'
import { observeHistory } from '../../../../shared/ai-vault/local-codex-observer'
import { markCodexCards, publishCodexCards, useCodexCatalog } from './local-codex-agents'

const storageKey = 'orca.localCodex.unreadCompletions'
function restoredCompletions(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (Array.isArray(saved)) {
      return new Set(saved.filter((id): id is string => typeof id === 'string').slice(-512))
    }
  } catch {
    // Storage can be unavailable in a temporary profile.
  }
  return new Set()
}
function without(ids: Set<string>, id: string) {
  if (!ids.has(id)) {
    return ids
  }
  const next = new Set(ids)
  next.delete(id)
  return next
}

export function useLocalCodexNotices(
  api: LocalCodexHistoryApi | undefined,
  selected: string | undefined,
  show: (row: LocalCodexThread) => void
) {
  const zh = useIntlLocale().startsWith('zh')
  const [transient, setUnread] = useState<Set<string>>(() => new Set())
  const [completed, setCompleted] = useState(restoredCompletions)
  const unread = useMemo(() => new Set([...transient, ...completed]), [transient, completed])
  const [revision, refresh] = useState(0)
  const publish = useEffectEvent((list: LocalCodexList | undefined) =>
    publishCodexCards(list, unread, new Date())
  )
  useEffect(() => {
    if (!api) {
      return
    }
    const stop = observeHistory(2200, async (current) => {
      const list = await api.list().catch(() => undefined)
      if (!current()) {
        return
      }
      publish(list)
    })
    return stop
  }, [api, revision])
  useEffect(() => {
    publishCodexCards(useCodexCatalog.getState().list, unread)
  }, [unread])
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...completed]))
    } catch {
      // Keep the indicator usable in memory.
    }
  }, [completed])
  const mark = useCallback((ids: string[], value: boolean) => {
    // The phone requests the new list before React effects can publish the read mark.
    markCodexCards(ids, value)
    setCompleted((old) =>
      value ? new Set([...old, ...ids].slice(-512)) : ids.reduce(without, old)
    )
    if (!value) {
      setUnread((old) => ids.reduce(without, old))
      for (const id of ids) {
        toast.dismiss(`local-codex-${id}`)
      }
    }
  }, [])
  const open = useCallback(
    (row: LocalCodexThread) => {
      mark([row.id], false)
      show(row)
    },
    [show, mark]
  )
  useEffect(() => {
    if (!api) {
      return
    }
    useCodexCatalog.setState({ open, mark, refresh: () => refresh((n) => n + 1) })
    return () =>
      useCodexCatalog.setState({
        list: undefined,
        cards: [],
        open: undefined,
        mark: undefined,
        refresh: undefined
      })
  }, [api, open, mark])
  useEffect(() => {
    api?.viewing?.(selected ?? null)
    // Desktop omits unloaded side chats from the global list. Discover them per opened owner.
    const owner = useCodexCatalog.getState().list?.threads.find((row) => row.id === selected)
    if (owner && !owner.archived && !owner.access && !owner.sideParent && owner.group !== 'other') {
      void api?.manage?.({ kind: 'sideChats', id: owner.id }).catch(() => undefined)
    }
    const read = () => {
      if (!selected || !document.hasFocus()) {
        return
      }
      setUnread((old) => without(old, selected))
      toast.dismiss(`local-codex-${selected}`)
    }
    read()
    window.addEventListener('focus', read)
    return () => {
      window.removeEventListener('focus', read)
      api?.viewing?.(null)
    }
  }, [api, selected])
  useEffect(() => {
    if (!api) {
      return
    }
    return api.onNotice?.(({ id, kind, action, title }) => {
      if (action === 'sound') {
        const prefs = useAppStore.getState().settings?.notifications
        void playDesktopNotificationSound(prefs?.customSoundId, prefs?.customSoundVolume)
        return
      }
      const reveal = async () => {
        const list = await api.list().catch(() => null)
        const row = list?.threads.find((r) => r.id === id && !r.access)
        if (row) {
          open(row)
        } else {
          toast.error(zh ? '暂时无法打开该会话' : 'This chat is unavailable')
        }
      }
      if (action === 'open') {
        void reveal()
        return
      }
      refresh((n) => n + 1)
      if (kind === 'done' || kind === 'failed') {
        setCompleted((old) => new Set([...without(old, id), id].slice(-512)))
      } else if (selected !== id || !document.hasFocus()) {
        setUnread((old) => new Set([...old, id]))
      }
      if (action !== 'announce') {
        return
      }
      const question = kind === 'waiting' || kind === 'permission'
      const label = noticeLabel(kind, zh)
      const current = question
        ? useCodexCatalog.getState().list?.threads.find((row) => row.id === id && !row.access)
        : undefined
      toast(title ?? label, {
        id: `local-codex-${id}`,
        description: title ? label : current?.title,
        duration: question ? 15000 : 7000,
        action: { label: zh ? '查看' : 'Open', onClick: () => void reveal() }
      })
    })
  }, [api, open, selected, zh])
  return { unread, open }
}
