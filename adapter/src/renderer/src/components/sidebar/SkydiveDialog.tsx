import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { MonitorPlay } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter
} from '@/components/ui/dialog'
import type { Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
import { useSkydive } from '../../../../shared/ai-vault/use-skydive'

type Props = { manage: Manage; zh: boolean }
export function SkydiveDialog(props: Props) {
  const t = useTranslate()
  const title = t('skydive.title', 'Skydive')
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        size="icon-xs"
        variant="ghost"
        title={title}
        aria-label={title}
        onClick={() => setOpen(true)}
      >
        <MonitorPlay size={14} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <Panel {...props} />}
      </Dialog>
    </>
  )
}
function Panel({ manage, zh }: Props) {
  const t = useTranslate()
  const title = t('skydive.title', 'Skydive')
  const sky = useSkydive(manage, createNonSecureContextUuid, zh)
  return (
    <DialogContent surface="security">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{sky.hint}</DialogDescription>
      </DialogHeader>
      <p role="status" className="text-sm">
        {sky.status}
      </p>
      <Textarea
        aria-label={title}
        rows={4}
        maxLength={4000}
        placeholder={t('skydive.task', 'Enter a task for this PC')}
        value={sky.text}
        onChange={(e) => sky.setText(e.target.value)}
      />
      {sky.notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {sky.notice}
        </p>
      )}
      <DialogFooter>
        <Button
          variant="ghost"
          disabled={sky.busy || !sky.connected}
          onClick={() => void sky.run('disable')}
        >
          {t('skydive.disable', 'Disable helper')}
        </Button>
        <Button
          variant="outline"
          disabled={sky.busy || !sky.connected}
          onClick={() => void sky.run('stop')}
        >
          {sky.stop}
        </Button>
        <Button disabled={sky.disabled} onClick={sky.submit}>
          {sky.title}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
