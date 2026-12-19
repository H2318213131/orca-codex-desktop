import { createContext, useContext, useEffect, useState } from 'react'
import {
  originalImageKey,
  readOriginalImage
} from '../../../../../../shared/ai-vault/local-codex-images'
import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'

export const CodexImageThread = createContext<string | null>(null)
export function useCodexOriginals(blocks: NativeChatBlock[]) {
  const id = useContext(CodexImageThread)
  const keys = id
    ? blocks
        .flatMap((b) =>
          b.type === 'image-ref' && b.url && originalImageKey.test(b.url) ? [b.url] : []
        )
        .join(' ')
    : ''
  const [loaded, setLoaded] = useState<{ id: string; urls: Map<string, string> }>()
  useEffect(() => {
    if (!id || !keys) {
      return
    }
    const read = window.api.aiVault.localCodex?.image
    if (!read) {
      return
    }
    const controller = new AbortController()
    const urls = new Map<string, string>()
    async function load(thread: string, fetch: NonNullable<typeof read>) {
      for (const key of new Set(keys.split(' '))) {
        const url = await readOriginalImage(
          key,
          (offset) => fetch(thread, key, offset),
          controller.signal
        ).catch(() => null)
        if (controller.signal.aborted) {
          return
        }
        if (url) {
          urls.set(key, url)
        }
        setLoaded({ id: thread, urls: new Map(urls) })
      }
    }
    void load(id, read)
    return () => controller.abort()
  }, [id, keys])
  if (!keys) {
    return blocks
  }
  return blocks.map((block) => {
    if (block.type !== 'image-ref' || !block.url || !originalImageKey.test(block.url)) {
      return block
    }
    return { ...block, url: loaded && loaded.id === id ? loaded.urls.get(block.url) : undefined }
  })
}
