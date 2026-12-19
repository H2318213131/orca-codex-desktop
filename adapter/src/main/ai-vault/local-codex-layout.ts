import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import {
  groupLocalCodexThreads,
  type LocalCodexChange,
  type LocalCodexList
} from '../../shared/ai-vault/contracts/local-codex-history'
import { unavailable } from './local-codex-files'
import { recentRanges, defaultRecentRange } from '../../shared/ai-vault/local-codex-recent'

const schema = lazyZodSchema(() => {
  const ids = z.array(z.string())
  return z.object({
    workspaceView: z.boolean().optional(),
    recentRange: z.enum(recentRanges).optional(),
    archived: ids,
    projects: ids,
    groups: z.array(z.tuple([z.string(), ids]))
  })
})
type Layout = z.infer<typeof schema>
function file() {
  return join(getAppEnvironment().getPath('userData'), 'local-codex-layout.json')
}
async function load(): Promise<Layout> {
  try {
    return schema.parse(JSON.parse(await readFile(file(), 'utf8')))
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { archived: [], projects: [], groups: [] }
    }
    throw error
  }
}
export async function isCodexArchived(id: string) {
  return (await load()).archived.includes(id)
}
function rank(ids: string[]) {
  return new Map(ids.map((id, i) => [id, i]))
}
function apply(list: LocalCodexList, layout: Layout): LocalCodexList {
  const archived = new Set(layout.archived),
    projects = rank(layout.projects)
  const groups = new Map(layout.groups.map(([key, order]) => [key, rank(order)]))
  return {
    ...list,
    workspaceView: layout.workspaceView ?? false,
    recentRange: layout.recentRange ?? defaultRecentRange,
    projects: [...list.projects].sort(
      (a, b) => (projects.get(a.id) ?? Infinity) - (projects.get(b.id) ?? Infinity)
    ),
    threads: list.threads
      .filter((row) => !row.sideParent || !archived.has(row.sideParent))
      .map((row) => {
        const order = groups.get(row.pinned ? 'pinned' : (row.group ?? 'other'))
        return {
          ...row,
          archived: archived.has(row.id),
          order: order ? (order.get(row.id) ?? -1) : row.order
        }
      })
  }
}
export async function organized(list: LocalCodexList) {
  return apply(list, await load())
}
export function changeLayout(
  base: LocalCodexList,
  layout: Layout,
  change: LocalCodexChange
): Layout {
  if (change.kind === 'recentRange') {
    if (!recentRanges.includes(change.range)) {
      throw unavailable()
    }
    return { ...layout, recentRange: change.range }
  }
  if (change.kind === 'workspaceView') {
    if (typeof change.enabled !== 'boolean') {
      throw unavailable()
    }
    return { ...layout, workspaceView: change.enabled }
  }
  const list = apply(base, layout)
  const { id, kind } = change
  if (kind === 'archive') {
    if (typeof change.archived !== 'boolean' || !list.threads.some((r) => r.id === id)) {
      throw unavailable()
    }
    const archived = new Set(layout.archived)
    if (change.archived) {
      archived.add(id)
    } else {
      archived.delete(id)
    }
    return { ...layout, archived: [...archived] }
  }
  if (
    (kind !== 'thread' && kind !== 'project') ||
    typeof change.after !== 'boolean' ||
    change.target === id
  ) {
    throw unavailable()
  }
  function move(rows: { id: string }[], target: string, after: boolean) {
    const order = rows.map((r) => r.id)
    if (!order.includes(id) || !order.includes(target)) {
      throw unavailable()
    }
    order.splice(order.indexOf(id), 1)
    order.splice(order.indexOf(target) + (after ? 1 : 0), 0, id)
    return order
  }
  if (kind === 'project') {
    return { ...layout, projects: move(list.projects, change.target, change.after) }
  }
  for (const [key, rows] of groupLocalCodexThreads(list, list.threads)) {
    if (rows.some((r) => r.id === id)) {
      const groups = new Map(layout.groups)
      groups.set(key, move(rows, change.target, change.after))
      return { ...layout, groups: [...groups] }
    }
  }
  throw unavailable()
}
let pending = Promise.resolve()
export function organize(list: LocalCodexList, change: LocalCodexChange) {
  const next = pending.then(async () => {
    const layout = changeLayout(list, await load(), change)
    const path = file()
    await writeFile(`${path}.tmp`, JSON.stringify(layout), { mode: 0o600 })
    await rename(`${path}.tmp`, path)
    if (change.kind === 'archive' && change.archived) {
      const { codexCollaboration } = await import('./local-codex-collaboration')
      codexCollaboration.revoke(change.id)
    }
  })
  pending = next.catch(() => undefined)
  return next
}
