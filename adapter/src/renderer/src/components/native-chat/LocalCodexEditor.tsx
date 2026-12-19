import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  actionError,
  editorLabel,
  editorDescription,
  type Editor,
  type Manage
} from '../../../../shared/ai-vault/contracts/local-codex-actions'
export function LocalCodexEditor({
  initial,
  manage,
  close,
  zh
}: {
  initial: Editor
  manage: Manage
  close: () => void
  zh: boolean
}) {
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (busy) {
      return
    }
    setBusy(true)
    const result = await manage(draft).catch(() => ({ status: 'unknown' as const }))
    setBusy(false)
    if (draft.kind === 'rewind' && result.status === 'unknown') {
      setUncertain(true)
    }
    if (result.status === 'ok') {
      close()
    } else {
      setError(actionError(result.status, zh))
    }
  }
  const remove = draft.kind === 'delete'
  const [uncertain, setUncertain] = useState(false)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          close()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editorLabel(draft.kind, zh)}</DialogTitle>
          <DialogDescription>{editorDescription(draft.kind, zh)}</DialogDescription>
        </DialogHeader>
        {draft.kind === 'rename' ? (
          <Input
            autoFocus
            maxLength={60}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && draft.title.trim()) {
                void save()
              }
            }}
          />
        ) : draft.kind === 'edit' || draft.kind === 'rewind' ? (
          <Textarea
            autoFocus
            rows={6}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
        ) : null}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {zh ? '取消' : 'Cancel'}
          </Button>
          <Button
            variant={remove || draft.kind === 'rewind' ? 'destructive' : 'default'}
            disabled={
              busy ||
              uncertain ||
              (draft.kind === 'rename'
                ? !draft.title.trim()
                : draft.kind !== 'delete' && !draft.text.trim())
            }
            onClick={() => void save()}
          >
            {draft.kind === 'rewind'
              ? editorLabel(draft.kind, zh)
              : remove
                ? zh
                  ? '删除'
                  : 'Delete'
                : zh
                  ? '保存'
                  : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
