import { isAbsolute, resolve } from 'node:path'
import type { CatalogReader } from './local-codex-catalog'
import type { Call } from './local-codex-connection'
import { directory } from './local-codex-verified'

// The verified thread cwd identifies the catalog row. Its assigned project owns the file tree.
export async function liveFileProject(
  catalog: Awaited<ReturnType<CatalogReader>>,
  owner: string,
  cwd: string,
  call: Call
) {
  const row = catalog?.rows.find((r) => r.id === owner)
  if (!row || !catalog || !directory(cwd) || directory(row.project) !== directory(cwd)) {
    return
  }
  const live = catalog.withProjects?.(await call('projects', {}))
  const group = live?.place(row, row.native).group
  if (!group || group === 'chats' || group === 'other') {
    return
  }
  const root = live?.projects.find((p) => p.id === group)?.root
  if (!root || !isAbsolute(root) || /^[\\/]{2}/.test(root)) {
    return
  }
  return { id: group, root: resolve(root) }
}
