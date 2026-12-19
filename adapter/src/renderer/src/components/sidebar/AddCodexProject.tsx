import { useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { actionError, type Manage } from '../../../../shared/ai-vault/contracts/local-codex-actions'
export function AddCodexProject({
  manage,
  zh,
  added
}: {
  manage: Manage
  zh: boolean
  added: (id: string) => void
}) {
  const [root, setRoot] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = zh ? '添加 Codex 项目' : 'Add Codex project'
  async function pick() {
    const path = await window.api.shell.pickDirectory({}).catch(() => null)
    if (!path) {
      return
    }
    setRoot(path)
    setName(path.split(/[\\/]/).findLast(Boolean) ?? path)
    setError('')
  }
  async function save() {
    if (busy || !name.trim()) {
      return
    }
    setBusy(true)
    const result = await manage({ kind: 'addProject', root, name }).catch(() => ({
      status: 'unknown' as const,
      projectId: undefined,
      existing: false
    }))
    setBusy(false)
    if (result.status !== 'ok' || !result.projectId) {
      setError(actionError(result.status, zh))
      return
    }
    setRoot('')
    added(result.projectId)
    toast(
      result.existing
        ? zh
          ? '该目录已在 Codex 中'
          : 'Already in Codex'
        : zh
          ? '已添加 Codex 项目'
          : 'Added Codex project'
    )
  }
  return (
    <>
      <Button
        size="icon-xs"
        variant="ghost"
        title={title}
        aria-label={title}
        onClick={() => void pick()}
      >
        <FolderPlus size={14} />
      </Button>
      <Dialog
        open={!!root}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setRoot('')
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {zh
                ? '同步到 Codex Desktop。如有目录确认提示，请在 Codex 中处理。'
                : 'Adds to Codex Desktop. Confirm the folder there if prompted.'}
            </DialogDescription>
          </DialogHeader>
          <p className="break-all text-sm text-muted-foreground">{root}</p>
          <label className="grid gap-2 text-sm">
            {zh ? '项目名称' : 'Project name'}
            <Input
              autoFocus
              disabled={busy}
              maxLength={128}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  void save()
                }
              }}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setRoot('')}>
              {zh ? '取消' : 'Cancel'}
            </Button>
            <Button disabled={busy || !name.trim()} onClick={() => void save()}>
              {busy ? (zh ? '等待 Codex…' : 'Waiting for Codex…') : zh ? '添加' : 'Add'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
