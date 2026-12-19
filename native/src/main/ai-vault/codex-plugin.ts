import { resolve } from 'node:path'
import type { PluginService } from '../plugins/plugin-service'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'

type Manager = Pick<PluginService, 'findApprovedPlugin' | 'onChanged'>
export const codexPluginKey = 'local.codex-desktop-bridge'
let allowed = () => false
let epoch = 0
const listeners = new Set<(enabled: boolean) => void>()

export function onCodexPluginChange(callback: (enabled: boolean) => void) {
  listeners.add(callback)
  return () => listeners.delete(callback)
}
export function codexPluginEnabled() {
  return allowed()
}

export function pluginTicket() {
  const issued = epoch
  const check = () => {
    if (issued !== epoch || !allowed()) {
      throw new Error('Codex Desktop plugin is disabled')
    }
  }
  check()
  return check
}

// Orca copies "From a folder" installs into a content-addressed directory.
export const releaseContentHash = '24a8341d7e76d1c13bd916c500b17a0a4f89d3a6069e3731b3940302dac03c60'

export function bindCodexPlugin(service: Manager | undefined, appPath: string) {
  const expected = normalizeRuntimePathForComparison(resolve(appPath, '../../plugin'))
  const check = () => {
    const entry = service?.findApprovedPlugin(codexPluginKey, true)
    return (
      !!entry &&
      entry.manifest.manifestVersion === 2 &&
      entry.manifest.version === '0.2.0' &&
      entry.manifest.execution === 'trusted-worker' &&
      entry.manifest.main === 'worker/main.mjs' &&
      (entry.isDev
        ? normalizeRuntimePathForComparison(entry.rootDir) === expected
        : entry.contentHash === releaseContentHash)
    )
  }
  let active = false
  const refresh = () => {
    const value = check()
    if (active !== value) {
      epoch++
      active = value
      for (const listener of listeners) {
        listener(value)
      }
    }
  }
  allowed = check
  const unsubscribe = service?.onChanged(refresh)
  refresh()
  return () => {
    unsubscribe?.()
    allowed = () => false
    epoch++
    for (const listener of listeners) {
      listener(false)
    }
  }
}
