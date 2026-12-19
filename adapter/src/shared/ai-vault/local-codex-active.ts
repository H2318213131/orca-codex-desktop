import { SSH_ACTIVE_PREFIX } from '../worktree/ssh-active-workspace'
export function codexAgentTitle(row: { sideParent?: string; title: string }) {
  return row.sideParent ? `/btw · ${row.title}` : row.title
}
export const CODEX_ACTIVE_GROUP = 'orca-local-codex-active'
const prefix = 'local-codex:'
export function codexActivePane(id: string) {
  return prefix + id
}
export function codexActiveId(pane: string | undefined) {
  return pane?.startsWith(prefix) ? pane.slice(prefix.length) : undefined
}

export function isMobileHomeOnlyWorktree(id: string) {
  return id === CODEX_ACTIVE_GROUP || id.startsWith(SSH_ACTIVE_PREFIX)
}
