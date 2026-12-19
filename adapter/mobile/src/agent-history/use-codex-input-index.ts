import { useEffect, useMemo, useState } from 'react'
import * as z from 'zod'
import type { LocalCodexPage } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  nativeChatUserMessagePreview,
  truncateOutlinePreview,
  AGENT_SESSION_OUTLINE_PREVIEW_MAX_CHARS
} from '../../../src/shared/agent-session/view/messages/agent-session-conversation-outline'
import {
  mergeNativeChatRailOutline,
  type NativeChatRailOutlineEntry
} from '../../../src/shared/native-chat/transcript/native-chat-message-rail'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { defineRpcOperation, runRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const entry = z.object({ id: z.string(), text: z.string(), hasImages: z.boolean() })

const outline = defineRpcOperation({
  name: 'aiVault.local-codex-outline',
  method: 'aiVault.localCodexRead',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant(
    'local-codex-outline',
    z.object({ scope: z.string(), entries: z.array(entry), before: z.int().positive().nullable() })
  )
})

type Index = {
  client: RpcClient
  id: string
  anchor: string
  scope?: string
  entries: NativeChatRailOutlineEntry[]
  seen: Set<number>
  before: number | null
  failed?: boolean
}

export function useCodexInputIndex(client: RpcClient, id: string, page?: LocalCodexPage) {
  const [index, setIndex] = useState<Index>()
  const keys = page?.itemIds ?? page?.messages.map((m) => m.id)
  const cursor = page?.older?.before
  // Keep the indexed prefix across prepends, but discard it when the live window loses its anchor.
  const covered =
    cursor && index?.client === client && index.id === id && keys?.includes(index.anchor)
      ? index
      : undefined
  const anchor = covered?.anchor ?? keys?.[0]
  const before = covered ? covered.before : cursor
  useEffect(() => {
    if (!cursor || !anchor || !before || covered?.failed) {
      return
    }
    let current = true
    const base: Index = covered ?? { client, id, anchor, entries: [], seen: new Set(), before }
    const timer = setTimeout(() => {
      void runRpcOperation(
        client,
        outline,
        { id, outlineBefore: before },
        { failWhenDisconnected: true, timeoutMs: 20000 }
      )
        .then((result) => {
          if (!current) {
            return
          }
          if (base.scope && result.scope !== base.scope) {
            setIndex(undefined)
            return
          }
          const seen = new Set(base.seen).add(before)
          const ids = new Set(base.entries.map((e) => e.id))
          const earlier = result.entries
            .filter((e) => !ids.has(e.id))
            .map((e) => ({ ...e, slotIndex: null, timestamp: null }))
          setIndex({
            ...base,
            scope: result.scope,
            entries: [...earlier, ...base.entries],
            seen,
            before: result.before && !seen.has(result.before) ? result.before : null
          })
        })
        .catch(() => {
          if (current) {
            setIndex({ ...base, failed: true })
          }
        })
    }, 60)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [client, id, cursor, anchor, before, covered])
  if (index && !covered) {
    setIndex(undefined)
  }
  const messages = page?.messages
  const loaded = useMemo(
    () =>
      (messages ?? []).flatMap((message, slotIndex) => {
        if (
          message.role !== 'user' ||
          message.from ||
          message.orcaNotice ||
          message.stoppedBeforeStart
        ) {
          return []
        }
        const preview = nativeChatUserMessagePreview(message)
        return [
          {
            id: message.id,
            text: truncateOutlinePreview(preview.text, AGENT_SESSION_OUTLINE_PREVIEW_MAX_CHARS),
            hasImages: preview.imageCount > 0,
            slotIndex,
            timestamp: message.timestamp
          }
        ]
      }),
    [messages]
  )
  const entries = useMemo(
    () => mergeNativeChatRailOutline(covered?.entries ?? null, loaded),
    [covered?.entries, loaded]
  )
  return {
    entries,
    before,
    failed: covered?.failed,
    retry: () => setIndex((old) => old && { ...old, failed: false })
  }
}
