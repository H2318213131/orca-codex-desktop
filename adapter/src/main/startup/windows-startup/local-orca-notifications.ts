import { app, shell } from 'electron'
import { access, lstat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

async function localOrcaNotificationId(): Promise<string | undefined> {
  const menu = process.env.ORCA_LOCAL_START_MENU
  if (process.platform !== 'win32' || app.isPackaged || !menu || !isAbsolute(menu)) {
    return
  }
  const appUserModelId = 'Orca.LocalDesktop'
  const cwd = resolve(app.getAppPath(), '..')
  const target = join(cwd, 'Orca.exe')
  const shortcut = join(menu, 'Orca 修改版.lnk')
  try {
    await access(target)
    const exists = await lstat(shortcut).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return undefined
      }
      throw error
    })
    if (exists && shell.readShortcutLink(shortcut).target.toLowerCase() !== target.toLowerCase()) {
      return
    }
    if (
      shell.writeShortcutLink(shortcut, exists ? 'update' : 'create', {
        target,
        cwd,
        icon: target,
        iconIndex: 0,
        description: 'Orca 修改版',
        appUserModelId
      })
    ) {
      return appUserModelId
    }
  } catch {
    console.warn('[notifications] Could not register the local Orca Start menu shortcut')
  }
  return undefined
}
export async function registerWindowsNotifications(packagedId: string) {
  if (process.platform === 'win32') {
    app.setAppUserModelId(
      app.isPackaged ? packagedId : ((await localOrcaNotificationId()) ?? process.execPath)
    )
  }
}
