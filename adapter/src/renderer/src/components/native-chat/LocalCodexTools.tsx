import { CodexIdleSettings, useDesktopCodexPresence } from './CodexIdleSettings'
import { PanelsTopLeft, Pin, PinOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/orca-session-address-prefix'
import type { LocalCodexHistoryApi } from '../../../../shared/ai-vault/contracts/local-codex-history'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { LocalTools } from '../../../../shared/ai-vault/use-local-codex-tools'
import { NativeChatDiffCard } from './tools/diffs/NativeChatDiffCard'

type Collaboration = NonNullable<LocalCodexHistoryApi['collaboration']>

function CollaborationControl({
  id,
  change,
  wake
}: {
  id: string
  change: Collaboration
  wake?: LocalCodexHistoryApi['coordinatorWake']
}) {
  const t = useTranslate()
  const [session, setSession] = useState<string | null>()
  const [automatic, setAutomatic] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    void change(id)
      .then(async (value) => ({ value, automatic: value && wake ? await wake(id, value) : false }))
      .then(
        ({ value, automatic }) => {
          if (live) {
            setAutomatic(automatic)
            setSession(value)
          }
        },
        () => {
          if (live) {
            setFailed(true)
          }
        }
      )
    return () => {
      live = false
    }
  }, [change, id, wake])
  const toggle = async () => {
    setBusy(true)
    setFailed(false)
    try {
      setSession(await change(id, !session))
      setAutomatic(false)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-2 border-t px-3 py-2">
      <span className="text-xs text-muted-foreground">
        {t(
          'components.native-chat.localCollaboration.notice',
          'Local Orca CLI and local agents can read and message this chat. Usage may be billed. Access ends when disabled, archived or Orca quits.'
        )}
      </span>
      {session && (
        <code className="select-text break-all text-xs">
          {ORCA_SESSION_ADDRESS_PREFIX}
          {session}
        </code>
      )}
      <Button variant="outline" size="sm" disabled={busy || session === undefined} onClick={toggle}>
        {session
          ? t('components.native-chat.localCollaboration.disable', 'Disable local collaboration')
          : t('components.native-chat.localCollaboration.enable', 'Enable local collaboration')}
      </Button>
      {session && wake && (
        <>
          <span className="text-xs text-muted-foreground">
            {t(
              'components.native-chat.localCollaboration.wakeNotice',
              'Worker reports can start a new turn when this chat is idle. This may use model credits.'
            )}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setFailed(false)
              try {
                setAutomatic(await wake(id, session, !automatic))
              } catch {
                setFailed(true)
              }
              setBusy(false)
            }}
          >
            {automatic
              ? t('components.native-chat.localCollaboration.wakeOff', 'Disable orchestration wake')
              : t('components.native-chat.localCollaboration.wakeOn', 'Enable orchestration wake')}
          </Button>
        </>
      )}
      {failed && (
        <span role="alert" className="text-xs text-destructive">
          {t(
            'components.native-chat.localCollaboration.failed',
            'Check that this chat is available on the current account.'
          )}
        </span>
      )}
    </div>
  )
}

export function LocalCodexTools({
  tools,
  zh,
  id,
  api,
  turn
}: {
  turn?: string
  tools: LocalTools
  zh: boolean
  id: string
  api: Pick<LocalCodexHistoryApi, 'collaboration' | 'coordinatorWake' | 'manage'>
}) {
  useDesktopCodexPresence(id, api.manage, turn)
  const { collaboration, coordinatorWake: wake } = api
  return (
    <>
      <Button
        size="icon-xs"
        variant="pane-title"
        title={tools.title}
        aria-label={tools.title}
        onClick={tools.open}
      >
        <PanelsTopLeft size={14} />
      </Button>
      <Dialog
        open={tools.visible}
        onOpenChange={(open) => {
          if (!open) {
            tools.close()
          }
        }}
      >
        <DialogContent className="max-h-[85vh] sm:max-w-2xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{tools.title}</DialogTitle>
          </DialogHeader>
          {tools.back && !tools.choosing && (
            <Button className="justify-self-start" variant="ghost" size="sm" onClick={tools.back}>
              {zh ? '返回' : 'Back'}
            </Button>
          )}
          {tools.search && (
            <Input
              value={tools.query}
              placeholder={zh ? '搜索当前目录中的文件' : 'Search files in this folder'}
              onChange={(event) => tools.search?.(event.target.value)}
            />
          )}
          <LocalCodexToolResults tools={tools} className="max-h-[60vh]">
            {api.manage && tools.home && tools.visible && (
              <CodexIdleSettings key={id} manage={api.manage} zh={zh} id={id} />
            )}
            {collaboration && tools.home && tools.visible && (
              <CollaborationControl key={id} id={id} change={collaboration} wake={wake} />
            )}
          </LocalCodexToolResults>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function LocalCodexToolResults({
  tools,
  children,
  className = ''
}: {
  tools: LocalTools
  children?: React.ReactNode
  className?: string
}) {
  return (
    <div className={`scrollbar-sleek overflow-auto ${className}`}>
      {tools.rows.map((row) => {
        const label = (
          <>
            <span className="break-all">{row.label}</span>
            {row.note && (
              <span className="text-xs text-muted-foreground break-all">{row.note}</span>
            )}
          </>
        )
        if (row.pin) {
          return (
            <div key={row.key} className="flex items-center">
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left"
                disabled={tools.busy}
                onClick={row.press}
              >
                {label}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title={row.pin.label}
                aria-label={row.pin.label}
                disabled={tools.busy}
                onClick={row.pin.press}
              >
                {row.pin.pinned ? <PinOff /> : <Pin />}
              </Button>
            </div>
          )
        }
        return row.press ? (
          <Button
            key={row.key ?? row.label}
            variant="ghost"
            className="h-auto w-full flex-col items-start whitespace-normal text-left"
            disabled={tools.busy}
            onClick={row.press}
          >
            <span className="flex flex-col gap-1 py-2">{label}</span>
          </Button>
        ) : (
          <div key={row.key ?? row.label} className="flex flex-col gap-1 px-3 py-2 text-sm">
            {label}
          </div>
        )
      })}
      {children}
      {tools.busy && <p role="status">…</p>}
      {tools.error && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {tools.error}
        </p>
      )}
      {tools.patches.map(({ key, file }) => (
        <NativeChatDiffCard key={key} file={file} initialOpen />
      ))}
      {tools.text !== undefined && (
        <pre className="select-text whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono text-xs">
          {tools.text}
        </pre>
      )}
    </div>
  )
}
