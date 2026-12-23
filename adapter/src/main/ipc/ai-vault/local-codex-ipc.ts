import { shell } from 'electron'
import { getTrustedUIRendererWindow } from '../ui'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'

export function registerLocalCodexHistory(ipc: IpcHandleRegistrar, store?: RuntimeStore) {
  ipc.handle('aiVault:localCodexWake', async (_event, id, session, enabled) =>
    (await import('../../ai-vault/local-codex-collaboration')).codexCollaboration.wake(
      id,
      session,
      enabled
    )
  )
  ipc.handle('aiVault:localCodexCollaboration', async (_event, id, enabled) =>
    (await import('../../ai-vault/local-codex-collaboration')).codexCollaboration.set(id, enabled)
  )
  ipc.handle('aiVault:localCodexQuestion', async (_event, id) =>
    (await import('../../ai-vault/local-codex-questions')).localQuestions.current(id)
  )
  ipc.handle('aiVault:localCodexAnswer', async (_event, input) =>
    (await import('../../ai-vault/local-codex-questions')).localQuestions.answer(input)
  )
  ipc.handle('aiVault:localCodexManage', async (event, action) =>
    (await import('../../ai-vault/local-codex-actions')).manageLocalCodex(action, {
      store,
      skydive:
        event.sender === getTrustedUIRendererWindow()?.webContents &&
        event.senderFrame === event.sender.mainFrame
          ? 'desktop'
          : undefined
    })
  )
  ipc.handle('aiVault:localCodexModel', async (_event, change) =>
    (await import('../../ai-vault/local-codex-model')).setLocalCodexModel(change)
  )
  ipc.handle('aiVault:localCodexSend', async (_event, id, request, text, action, images) =>
    (await import('../../ai-vault/local-codex-send')).sendLocalCodex(
      id,
      request,
      text,
      action,
      images
    )
  )
  const localHistory = import('../../ai-vault/local-codex-reader').then((module) =>
    module.localCodexHistory()
  )
  ipc.handle('aiVault:localCodexSuggestion', async (_event, id, turnId) => {
    const { readDesktopSuggestion } = await import('../../ai-vault/local-codex-suggestion')
    return readDesktopSuggestion(id, turnId)
  })
  ipc.handle('aiVault:localCodexImage', async (_event, id, key, offset) =>
    (await localHistory).image(id, key, offset)
  )
  ipc.handle('aiVault:localCodexHistoryWindow', async (_event, id, before) =>
    (await localHistory).historyWindow(id, before)
  )
  ipc.handle('aiVault:localCodexSync', async (_event, id, revision) =>
    (await localHistory).sync(id, revision)
  )
  ipc.handle('aiVault:localCodexOrganize', async (_event, change) =>
    (await localHistory).organize(change)
  )
  ipc.handle('aiVault:localCodexList', async () => (await localHistory).list())
  ipc.handle('aiVault:localCodexOpenDesktop', async (_event, id) =>
    shell.openExternal(await (await localHistory).desktopUrl(id))
  )
  ipc.handle('aiVault:localCodexRead', async (_event, id, cursor) =>
    (await localHistory).read(id, cursor)
  )
}
