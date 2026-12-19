import { useState, useEffect } from 'react'
import { X } from 'lucide-react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import type { NativeChatContextUsageSummary } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import {
  contextLevel,
  contextReminderTurn,
  MAX_REMINDER_TURNS,
  contextThresholds,
  contextRemaining,
  validContextThresholds,
  type ContextThresholds
} from '../../../../../shared/native-chat/settings/native-chat-context-warning'

export function useContextThresholds() {
  return contextThresholds(useAppStore((s) => s.settings?.nativeChatContextThresholds))
}
export function NativeChatContextWarning({
  usage,
  hasDraft
}: {
  usage: NativeChatContextUsageSummary
  hasDraft: boolean
}) {
  const t = useTranslate(),
    limits = useContextThresholds()
  const level = contextLevel(usage.percentage, limits)
  const reminder = contextReminderTurn(usage, limits)
  const [dismissed, dismiss] = useState<string | null>(null)
  useEffect(() => {
    if (!hasDraft) {
      dismiss(null)
    }
  }, [hasDraft])
  if (level === 'normal') {
    return null
  }
  const extra = reminder && dismissed !== reminder
  return (
    <div
      role="status"
      className={`flex items-center gap-2 px-2 py-1 text-xs ${level === 'critical' ? 'text-destructive' : 'text-chat-warning'}`}
    >
      <span>
        {t('components.native-chat.contextUsage.left', '{{percent}}% context left', {
          percent: Math.round(contextRemaining(usage.percentage))
        })}
        {extra &&
          ` ${t('components.native-chat.contextUsage.remind', 'Consider compacting before sending ({{turns}} turns since the warning).', { turns: limits.reminderTurns })}`}
      </span>
      {extra && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t('components.native-chat.contextUsage.dismiss', 'Dismiss for this turn')}
          onClick={() => dismiss(reminder)}
        >
          <X size={12} />
        </Button>
      )}
    </div>
  )
}
export function NativeChatContextThresholdControls({ limits }: { limits: ContextThresholds }) {
  const t = useTranslate(),
    update = useAppStore((s) => s.updateSettings)
  const [warn, setWarn] = useState(String(limits.warning)),
    [red, setRed] = useState(String(limits.critical)),
    [turns, setTurns] = useState(String(limits.reminderTurns))
  const [busy, setBusy] = useState(false)
  const next = { warning: Number(warn), critical: Number(red), reminderTurns: Number(turns) }
  const valid = warn !== '' && red !== '' && validContextThresholds(next)
  return (
    <div className="mt-3 grid gap-2 border-t border-border pt-2">
      {[
        {
          label: t('components.native-chat.contextUsage.warnAt', 'Warn at remaining (%)'),
          v: warn,
          set: setWarn,
          min: 1,
          max: 100
        },
        {
          label: t('components.native-chat.contextUsage.redAt', 'Red at remaining (%)'),
          v: red,
          set: setRed,
          min: 0,
          max: 99
        },
        {
          label: t('components.native-chat.contextUsage.turns', 'Remind again after (turns)'),
          v: turns,
          set: setTurns,
          min: 1,
          max: MAX_REMINDER_TURNS
        }
      ].map(({ label, v, set, min, max }) => (
        <label className="flex items-center justify-between gap-2 text-xs" key={label}>
          {label}
          <Input
            type="number"
            className="h-7 w-16"
            value={v}
            min={min}
            max={max}
            step={1}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      ))}
      {!valid && (
        <span className="text-xs text-destructive">
          {t(
            'components.native-chat.contextUsage.invalid',
            'Keep the red threshold below the warning threshold (0–100%) and choose 1–{{max}} turns.',
            { max: MAX_REMINDER_TURNS }
          )}
        </span>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={
          !valid ||
          busy ||
          (limits.warning === next.warning &&
            limits.critical === next.critical &&
            limits.reminderTurns === next.reminderTurns)
        }
        onClick={async () => {
          setBusy(true)
          try {
            await update({ nativeChatContextThresholds: next })
          } catch {
            toast.error(
              t(
                'components.native-chat.contextUsage.saveFailed',
                'Could not save context thresholds.'
              )
            )
          } finally {
            setBusy(false)
          }
        }}
      >
        {t('components.native-chat.contextUsage.save', 'Save thresholds')}
      </Button>
    </div>
  )
}
