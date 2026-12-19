import { ipcMain, type IpcMainEvent } from 'electron'
import type { LocalCodexNotice } from '../../../shared/ai-vault/contracts/local-codex-history'
import type {
  NotificationDispatchRequest,
  NotificationDispatchResult,
  NotificationSettings
} from '../../../shared/notifications/notification-settings-types'
import { isNotificationSourceEnabled } from '../../../shared/notifications/notification-source-gate'
import { getTrustedUIRendererWindow } from '../ui'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'

const clicks = new WeakMap<NotificationDispatchRequest, () => void>()
export function localCodexClick(request: NotificationDispatchRequest) {
  return clicks.get(request)
}
let previousStop: (() => void) | undefined
export async function startCodexDelivery(
  settings: () => NotificationSettings,
  dispatch: (request: NotificationDispatchRequest) => Promise<NotificationDispatchResult>,
  changed: () => void,
  runtime?: OrcaRuntimeService
) {
  const { watchCodexNotifications } = await import('../../ai-vault/local-codex-notifications')
  previousStop?.()
  let viewing: string | null = null
  function onViewing(event: IpcMainEvent, id: unknown) {
    if (event.sender === getTrustedUIRendererWindow()?.webContents) {
      viewing = typeof id === 'string' ? id : null
    }
  }
  ipcMain.on('aiVault:localCodexViewing', onViewing)
  function send(notice: LocalCodexNotice) {
    const win = getTrustedUIRendererWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('aiVault:localCodexNotice', notice)
    }
  }
  const deliver: Parameters<typeof watchCodexNotifications>[0] = async (request, target) => {
    const prefs = settings()
    const question = target.kind === 'waiting' || target.kind === 'permission'
    const focused = viewing === target.id && !!getTrustedUIRendererWindow()?.isFocused()
    const show =
      isNotificationSourceEnabled(prefs, request.source, request.agentState) &&
      (question || !prefs.suppressWhenFocused || !focused)
    send({ ...target, action: show ? 'announce' : 'unread' })
    const event = {
      ...request,
      worktreeLabel: target.title ?? request.worktreeLabel,
      isActiveWorktree: !question && viewing === target.id,
      requireDisplayConfirmation: process.platform === 'win32'
    }
    clicks.set(event, () => send({ ...target, action: 'open' }))
    const result = await dispatch(event)
    if (result.delivered) {
      send({ ...target, action: 'sound' })
    }
    console.info(
      '[notifications] Local Codex',
      target.kind,
      result.delivered ? 'shown' : result.reason
    )
  }
  const stop = watchCodexNotifications(deliver, changed, runtime)
  previousStop = () => {
    stop()
    ipcMain.removeListener('aiVault:localCodexViewing', onViewing)
  }
  return previousStop
}
