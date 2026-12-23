import { useEffect, useState } from 'react'
import type { LocalCodexHistoryApi } from '../../../../shared/ai-vault/contracts/local-codex-history'

export function useCodexPlugin(api?: LocalCodexHistoryApi) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    if (!api?.pluginActive || !api.onPluginChanged) {
      return
    }
    let current = true
    let retry: ReturnType<typeof setTimeout> | undefined
    const off = api.onPluginChanged((value) => {
      current = false
      clearTimeout(retry)
      setEnabled(value)
    })
    // On cold start, the renderer can mount before main registers the activation query.
    const active = api.pluginActive
    const query = async (attempt = 0) => {
      try {
        const value = await active()
        if (current) {
          setEnabled(value)
        }
      } catch {
        if (current && attempt < 4) {
          retry = setTimeout(() => void query(attempt + 1), 250 * 2 ** attempt)
        }
      }
    }
    void query()
    return () => {
      current = false
      clearTimeout(retry)
      off()
    }
  }, [api])
  return enabled ? api : undefined
}
