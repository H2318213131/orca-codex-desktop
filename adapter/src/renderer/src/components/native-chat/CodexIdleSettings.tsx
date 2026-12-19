import { useSyncExternalStore } from 'react'
import { codexActivePane } from '../../../../shared/ai-vault/local-codex-active'
import { useCodexPresence, useIdlePreferences } from '../../../../shared/ai-vault/use-codex-idle'
import type { Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  subscribeToNativeChatComposerDraft,
  readNativeChatComposerDraft
} from './drafts/native-chat-composer-draft-store'

export function useDesktopCodexPresence(id: string, manage?: Manage, turn?: string) {
  const key = codexActivePane(id)
  const draft = useSyncExternalStore(
    (listener) => subscribeToNativeChatComposerDraft(key, listener),
    () => readNativeChatComposerDraft(key)
  )
  useCodexPresence(
    id,
    manage,
    !!(
      draft.text ||
      draft.images.length ||
      draft.targetSelection ||
      Object.keys(draft.pastedTextFiles ?? {}).length
    ),
    turn
  )
}
export function CodexIdleSettings({ id, manage, zh }: { id: string; manage: Manage; zh: boolean }) {
  const ui = useIdlePreferences(id, manage, zh)
  return (
    <div className="grid gap-2 border-t px-3 py-2">
      <div className="flex items-center justify-between text-sm font-medium">
        {ui.title}
        <Button
          size="sm"
          variant="outline"
          disabled={!ui.ready || ui.busy || !ui.valid}
          onClick={() => void ui.save()}
        >
          {ui.saveLabel}
        </Button>
      </div>
      {ui.ready &&
        ui.groups.map((g) => (
          <div className="flex gap-1" key={g.items[0]!.value}>
            {g.items.map((item) => (
              <Button
                type="button"
                size="sm"
                key={item.value}
                variant={item.value === g.value ? 'secondary' : 'ghost'}
                aria-pressed={item.value === g.value}
                disabled={ui.busy}
                onClick={() => g.select(item.value)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        ))}
      {ui.fields.map((f) => (
        <label key={f.label} className="flex items-center justify-between gap-2 text-xs">
          {f.label}
          <Input
            type="number"
            min={1}
            step={1}
            disabled={ui.busy}
            value={f.text}
            onChange={(e) => f.set(e.target.value)}
            className="h-7 w-24"
          />
        </label>
      ))}
      {ui.summary && <span className="text-xs">{ui.summary}</span>}
      <span className="text-xs text-muted-foreground">{ui.info}</span>
      {ui.error && (
        <span role="alert" className="text-xs text-destructive">
          {ui.error}
        </span>
      )}
    </div>
  )
}
