import { visibleCodexState } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { useEffect } from 'react'
import { useCodexCatalog } from './local-codex-agents'
import { AgentStateDot, agentStateLabel } from '../agent/status/AgentStateDot'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { LocalCodexActivity } from '../../../../shared/ai-vault/contracts/local-codex-history'

export function useLocalCodexList(enabled: boolean, revision: number) {
  const list = useCodexCatalog((s) => (enabled ? s.list : undefined))
  const failed = useCodexCatalog((s) => enabled && s.failed)
  const readAt = useCodexCatalog((s) => (enabled ? s.readAt : undefined))
  useEffect(() => {
    if (enabled && revision) {
      useCodexCatalog.getState().refresh?.()
    }
  }, [enabled, revision])
  return { list, failed, readAt }
}

export function ActivityLabel({
  activity,
  compact = false
}: {
  activity?: LocalCodexActivity
  compact?: boolean
}) {
  const locale = useIntlLocale()
  const t = useTranslate()
  const state = visibleCodexState(activity)
  const label =
    activity?.compacting && state !== 'waiting' && state !== 'permission'
      ? locale.startsWith('zh')
        ? '正在压缩上下文…'
        : 'Compacting context…'
      : agentStateLabel(state, t)
  const time = activity?.at ? new Date(activity.at).toLocaleString(locale) : ''
  const title = [label, 'Codex Desktop', time].filter(Boolean).join(' · ')
  if (compact && state === 'unconfirmed') {
    return null
  }
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
      title={title}
    >
      <AgentStateDot state={state} title={null} />
      {(!compact || state === 'waiting' || state === 'permission') && label}
    </span>
  )
}
