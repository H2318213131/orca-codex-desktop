import {
  getRuntimePathBasename,
  normalizeRuntimePathForComparison as normalize
} from '../file-access/cross-platform-path'
import type { LocalCodexList, LocalCodexProject } from './contracts/local-codex-history'
import type { Manage } from './contracts/local-codex-actions'
import { chatDraft } from './local-codex-draft'

export const CODEX_DESKTOP_LABEL = 'Codex Desktop'

export function localCodexRoot(root?: string | null) {
  const path = root?.replace(/^\\\\\?\\([a-z]:\\)/i, '$1')
  return path &&
    /^[a-z]:[\\/]/i.test(path) &&
    !/^[a-z]:[\\/]*$/i.test(path) &&
    !/(^|[\\/])\.\.?([\\/]|$)|\p{Cc}/u.test(path)
    ? path
    : undefined
}

// Only a primary root is launchable. A sibling checkout or an alias must never inherit its target.
export async function workspaceDraft(
  root: string,
  zh: boolean,
  list: () => Promise<LocalCodexList>,
  manage: Manage
) {
  const path = localCodexRoot(root)
  if (!path) {
    throw new Error('Invalid workspace directory')
  }
  const key = normalize(path)
  const lookup = async (): Promise<LocalCodexProject | undefined> => {
    const catalog = await list()
    if (!catalog.desktop) {
      throw new Error('Desktop unavailable')
    }
    const matches = catalog.projects.filter((p) => normalize(p.root) === key)
    if (matches.length > 1 || (matches.length === 1 && !matches[0]?.revision)) {
      throw new Error('Ambiguous or stale workspace')
    }
    return matches[0]
  }
  const existing = await lookup()
  if (existing) {
    return chatDraft(existing, zh)
  }
  const result = await manage({
    kind: 'addProject',
    root: path,
    name: getRuntimePathBasename(path)
  })
  if (result.status !== 'ok' || !result.projectId) {
    throw new Error('Registration not confirmed')
  }
  // Desktop snapshots can precede the registration receipt. Retry reads only.
  for (const wait of [0, 350, 850, 1300]) {
    if (wait) {
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
    const project = await lookup()
    if (project?.id === result.projectId) {
      return chatDraft(project, zh)
    }
    if (project) {
      break
    }
  }
  throw new Error('Workspace not confirmed')
}
