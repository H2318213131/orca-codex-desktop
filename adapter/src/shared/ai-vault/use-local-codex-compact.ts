import { useRef, useState } from 'react'
import { requestCompact, type Manage } from './contracts/local-codex-actions'
import type { LocalCodexPage } from './contracts/local-codex-history'
export function useLocalCodexCompact(
  id: string,
  page: LocalCodexPage | undefined,
  manage: Manage | undefined,
  zh: boolean,
  notify: (message: string) => void
) {
  const [starting, setStarting] = useState(false)
  const inFlight = useRef(false)
  const compacted = page?.activity.compacted === true
  const doneLabel = zh ? '上下文已压缩' : 'Context already compacted'
  const compacting = !compacted && (starting || !!page?.activity.compacting)
  const compactLabel = compacted
    ? doneLabel
    : compacting
      ? zh
        ? '正在压缩上下文…'
        : 'Compacting context…'
      : zh
        ? '压缩上下文'
        : 'Compact context'
  async function compact() {
    if (compacting || compacted || inFlight.current) {
      throw new Error(compactLabel)
    }
    inFlight.current = true
    setStarting(true)
    try {
      const already = await requestCompact(manage, id, page?.latestTurnId, zh)
      notify(already ? doneLabel : zh ? '已请求压缩上下文' : 'Context compaction requested')
    } finally {
      inFlight.current = false
      setStarting(false)
    }
  }
  const tryCompact = () =>
    compact().then(
      () => true,
      (error) => {
        notify(String(error))
        return false
      }
    )
  return { compact, compacting, compacted, compactLabel, tryCompact }
}
