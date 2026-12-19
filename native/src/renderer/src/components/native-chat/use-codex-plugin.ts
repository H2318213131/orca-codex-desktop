import { useEffect, useState } from 'react'
import type { LocalCodexHistoryApi } from '../../../../shared/ai-vault/contracts/local-codex-history'

export function useCodexPlugin(api?: LocalCodexHistoryApi) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    if (!api?.pluginActive || !api.onPluginChanged) {
      return
    }
    let current = true
    const off = api.onPluginChanged((value) => {
      current = false
      setEnabled(value)
    })
    void api
      .pluginActive()
      .then((value) => {
        if (current) {
          setEnabled(value)
        }
      })
      .catch(() => {
        if (current) {
          setEnabled(false)
        }
      })
    return () => {
      current = false
      off()
    }
  }, [api])
  return enabled ? api : undefined
}
