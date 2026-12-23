import { app, ipcMain } from 'electron'
import {
  bindCodexPlugin,
  codexPluginKey,
  skydiveSettingChanged,
  codexPluginEnabled,
  onCodexPluginChange
} from '../../ai-vault/codex-plugin'
import type { PluginService } from '../../plugins/plugin-service'
import { getPluginsDataDir } from '../../plugins/discovery/plugin-discovery'
import { PluginKvStore } from '../../plugins/storage/plugin-storage-store'
import { getTrustedUIRendererWindow } from '../ui'

export function registerCodexPluginLifecycle(service: PluginService | undefined) {
  ipcMain.handle('aiVault:codexPluginActive', () => codexPluginEnabled())
  const off = onCodexPluginChange((enabled) => {
    const win = getTrustedUIRendererWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('aiVault:codexPluginChanged', enabled)
    }
  })
  const settings =
    service &&
    new PluginKvStore(
      getPluginsDataDir(service.options.userDataPath),
      codexPluginKey,
      'settings.json'
    )
  const unbind = bindCodexPlugin(
    service,
    app.getAppPath(),
    () => settings?.get('allowSkydive') === true
  )
  const unwatch = service?.panelBridge.onDataChange((key, area, name) => {
    if (key === codexPluginKey && area === 'settings' && name === 'allowSkydive') {
      skydiveSettingChanged()
    }
  })
  app.once('before-quit', () => {
    unwatch?.()
    off()
    unbind()
    ipcMain.removeHandler('aiVault:codexPluginActive')
  })
}
