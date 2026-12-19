import { app, ipcMain } from 'electron'
import {
  bindCodexPlugin,
  codexPluginEnabled,
  onCodexPluginChange
} from '../../ai-vault/codex-plugin'
import type { PluginService } from '../../plugins/plugin-service'
import { getTrustedUIRendererWindow } from '../ui'

export function registerCodexPluginLifecycle(service: PluginService | undefined) {
  ipcMain.handle('aiVault:codexPluginActive', () => codexPluginEnabled())
  const off = onCodexPluginChange((enabled) => {
    const win = getTrustedUIRendererWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('aiVault:codexPluginChanged', enabled)
    }
  })
  const unbind = bindCodexPlugin(service, app.getAppPath())
  app.once('before-quit', () => {
    off()
    unbind()
    ipcMain.removeHandler('aiVault:codexPluginActive')
  })
}
