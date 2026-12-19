import { normalizeRuntimePathForComparison as normalize } from '../file-access/cross-platform-path'
import { localWorkspaceIndex, matchCodexWorkspaces, type Workspace } from './local-codex-workspaces'
import type { LocalCodexList, LocalCodexThread } from './contracts/local-codex-history'

type Bucket = LocalCodexList & { hostPath?: string }
export type CodexPlacement = {
  source: LocalCodexList
  separate: Bucket
  attached: Map<string, Bucket>
}

export function placeCodexThreads(
  list: LocalCodexList,
  candidates: readonly Workspace[]
): CodexPlacement {
  const attached = new Map<string, Bucket>()
  if (!list.workspaceView) {
    return { source: list, separate: list, attached }
  }
  const byPath = localWorkspaceIndex(candidates)
  const roots = matchCodexWorkspaces(list.projects, candidates)
  const owners = new Map<string, Workspace>()
  function bucket(row: Workspace) {
    let b = attached.get(row.worktreeId)
    if (!b) {
      b = { ...list, hostPath: row.path, projects: [], threads: [] }
      attached.set(row.worktreeId, b)
    }
    return b
  }
  const separate: Bucket = { ...list, projects: [], threads: [] }
  for (const p of list.projects) {
    const row = byPath.get(normalize(p.root))
    if (row && roots.get(row.worktreeId) === p.id) {
      owners.set(p.id, row)
      bucket(row).projects.push(p)
    } else {
      separate.projects.push(p)
    }
  }
  for (const t of list.threads) {
    if (t.pinned || t.archived || t.group === 'chats') {
      separate.threads.push(t)
      continue
    }
    const info = t.workspace
    const owner = owners.get(t.group ?? '')
    const exact = info && !info.missing ? byPath.get(normalize(info.path)) : undefined
    const repository = info?.repo ? byPath.get(normalize(info.repo)) : undefined
    // Only project roots own project actions. A checkout receives the original thread unchanged.
    const conflict =
      exact &&
      !owner &&
      list.projects.some((p) => p.id === t.group && normalize(p.root) === normalize(exact.path))
    const target = conflict ? undefined : (exact ?? repository ?? owner)
    const destination = target ? bucket(target) : separate
    destination.threads.push(t)
  }
  return { source: list, separate, attached }
}

export function workspaceBands(items: LocalCodexThread[], enabled: boolean, hostPath?: string) {
  const bands = new Map<
    string,
    { key: string; label?: string; kind: 'history' | 'git' | 'folder'; items: LocalCodexThread[] }
  >()
  const names = new Map<string, number>()
  for (const row of items) {
    const hint =
      enabled && !row.archived && !row.pinned && row.group !== 'chats' ? row.workspace : undefined
    const path = hint && normalize(hint.path)
    const key = path && path !== normalize(hostPath ?? '') ? path : ''
    let band = bands.get(key)
    if (!band) {
      const leaf = path?.split('/').pop()
      const label =
        key && hint
          ? hint.repo && leaf && leaf !== hint.label
            ? `${leaf} · ${hint.label}`
            : hint.label
          : undefined
      band = {
        key,
        label,
        kind: hint?.missing ? 'history' : hint?.repo ? 'git' : 'folder',
        items: []
      }
      if (label) {
        names.set(label, (names.get(label) ?? 0) + 1)
      }
      bands.set(key, band)
    }
    band.items.push(row)
  }
  for (const band of bands.values()) {
    if (band.label && (names.get(band.label) ?? 0) > 1) {
      band.label = band.items[0]!.workspace!.path
    }
  }
  return [...bands.values()].sort((a, b) => Number(!!a.key) - Number(!!b.key))
}
