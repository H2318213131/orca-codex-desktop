import * as z from 'zod'
import { basename, join, normalize, sep } from 'node:path'
import type {
  LocalCodexProject,
  LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'
import { asRecord } from './parsing/session-record-fields'
import { localCodexRoot } from '../../shared/ai-vault/local-codex-workspace-draft'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import { queryCodexSnapshot, snapshotVersion } from './local-codex-snapshot'

const keys = [
  'local-projects',
  'project-order',
  'projectless-thread-ids',
  'thread-project-assignments',
  'pinned-thread-ids',
  'sidebar-project-thread-orders',
  'app-server-project-id-by-legacy-project-id-by-host'
]
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}
function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}
function pathKey(value: string) {
  if (!value) {
    return ''
  }
  const path = normalize(value.replace(/^\\\\\?\\/, '')).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? path.toLowerCase() : path
}

function layout(settings: Map<string, unknown>) {
  const saved = asRecord(settings.get('local-projects')) ?? {}
  const order = new Set([...strings(settings.get('project-order')), ...Object.keys(saved)])
  const projects: LocalCodexProject[] = []
  const roots: { key: string; id: string }[] = []
  const owners = new Map<string, LocalCodexProject>()
  const aliases = new Map<string, string>()
  for (const id of order) {
    const project = asRecord(saved[id])
    if (!project) {
      continue
    }
    const paths = strings(project.rootPaths)
    const root = paths[0] ?? ''
    const row = { id, root, name: text(project.name).trim() || basename(root) || id }
    const single = paths.length === 1 && localCodexRoot(root)
    if (single) {
      const key = normalizeRuntimePathForComparison(single)
      const owner = owners.get(key)
      if (owner) {
        owner.merged = true
        aliases.set(id, owner.id)
        continue
      }
      owners.set(key, row)
    }
    projects.push(row)
    for (const path of paths) {
      const key = pathKey(path)
      if (key) {
        roots.push({ id, key })
      }
    }
  }
  roots.sort((a, b) => b.key.length - a.key.length)
  const byId = new Map(projects.map((p) => [p.id, p]))
  const mappings = asRecord(settings.get('app-server-project-id-by-legacy-project-id-by-host'))
  for (const host of Object.values(mappings ?? {})) {
    for (const [id, native] of Object.entries(asRecord(host) ?? {})) {
      const owner = aliases.get(id) ?? id
      if (byId.has(owner) && typeof native === 'string' && !byId.has(native)) {
        aliases.set(native, owner)
      }
    }
  }
  const assignments = asRecord(settings.get('thread-project-assignments'))
  const projectless = new Set(strings(settings.get('projectless-thread-ids')))
  const pins = strings(settings.get('pinned-thread-ids'))
  const custom = asRecord(settings.get('sidebar-project-thread-orders')) ?? {}
  const ranks = new Map<string, Map<string, number>>()
  for (const [key, value] of Object.entries(custom)) {
    const ids = strings(asRecord(value)?.threadIds)
    const group =
      aliases.get(key) ??
      (byId.has(key) ? key : ids.some((id) => projectless.has(id)) ? 'chats' : key)
    const positions = ranks.get(group) ?? new Map<string, number>()
    for (const id of ids) {
      if (!positions.has(id)) {
        positions.set(id, positions.size)
      }
    }
    ranks.set(group, positions)
  }
  function locate(id: string, cwd: string, native: string) {
    const assigned = text(asRecord(assignments?.[id])?.projectId)
    if (!assigned && projectless.has(id)) {
      return 'chats'
    }
    const explicit = assigned || native
    if (explicit) {
      const key = aliases.get(explicit) ?? explicit
      return byId.has(key) ? key : 'other'
    }
    const path = pathKey(cwd)
    return roots.find((r) => path === r.key || path.startsWith(r.key + sep))?.id ?? 'other'
  }
  function place(row: LocalCodexThread, native = ''): LocalCodexThread {
    const group = locate(row.id, row.project, native)
    const placed = {
      ...row,
      group,
      project: byId.get(group)?.name ?? '',
      pinned: !row.archived && pins.includes(row.id)
    }
    const position = rank(placed)
    return Number.isFinite(position) ? { ...placed, order: position } : placed
  }
  function rank(row: LocalCodexThread) {
    return row.pinned ? pins.indexOf(row.id) : (ranks.get(row.group ?? '')?.get(row.id) ?? Infinity)
  }
  return { projects, place }
}

let lastIds: { version: string; ids: Set<string> | null } | undefined
export async function desktopThreadIds(root: string) {
  const path = join(root, 'sqlite', 'codex.db')
  const version = await snapshotVersion(path)
  if (lastIds?.version === version) {
    return lastIds.ids
  }
  const ids = await readIds(root)
  if ((await snapshotVersion(path)) === version) {
    lastIds = { version, ids }
  }
  return ids
}
async function readIds(root: string) {
  return queryCodexSnapshot(
    join(root, 'sqlite', 'codex.db'),
    (db) =>
      new Set(
        db
          .prepare(
            "SELECT thread_id FROM local_thread_catalog WHERE host_id='local' AND missing_candidate=0"
          )
          .all()
          .map((row) => text(row.thread_id))
      )
  )
}

let cached:
  | { version: string; catalog: NonNullable<Awaited<ReturnType<typeof readCatalog>>> }
  | undefined
async function catalogVersion(root: string) {
  return JSON.stringify([
    root,
    await snapshotVersion(join(root, 'sqlite', 'codex.db')),
    await snapshotVersion(join(root, '.codex-global-state.sqlite'))
  ])
}
type Catalog = NonNullable<Awaited<ReturnType<typeof desktopCatalog>>>
export type CatalogReader = (
  root: string
) => Promise<(Omit<Catalog, 'withProjects'> & Partial<Pick<Catalog, 'withProjects'>>) | null>
export async function desktopCatalog(root: string) {
  const version = await catalogVersion(root)
  if (cached?.version === version) {
    return cached.catalog
  }
  const catalog = await readCatalog(root)
  if (catalog && version === (await catalogVersion(root))) {
    cached = { version, catalog }
  }
  return catalog
}
const liveProjects = z.object({
  status: z.literal('ok'),
  pinnedThreadIds: z.array(z.string()).optional(),
  pinnedSides: z.array(z.object({ id: z.uuid(), parent: z.uuid(), title: z.string() })).catch([]),
  order: z.array(z.string()),
  rows: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      rootPaths: z.array(z.string()),
      revision: z.string().optional()
    })
  )
})
export function liveProjectLayout(settings: Map<string, unknown>, raw: unknown) {
  const parsed = liveProjects.safeParse(raw)
  if (!parsed.success) {
    return null
  }
  const { rows, order, pinnedThreadIds } = parsed.data
  const current = new Map(settings)
  if (pinnedThreadIds !== undefined) {
    current.set('pinned-thread-ids', pinnedThreadIds)
  }
  current.set('local-projects', Object.fromEntries(rows.map((row) => [row.id, row])))
  current.set('project-order', order)
  const placed = layout(current)
  const versions = new Map(rows.map((row) => [row.id, row.revision]))
  return {
    ...placed,
    pinnedSides: parsed.data.pinnedSides,
    projects: placed.projects.map((p) => ({ ...p, revision: versions.get(p.id) }))
  }
}
async function readCatalog(root: string) {
  const rows = await queryCodexSnapshot(join(root, 'sqlite', 'codex.db'), (db) =>
    db
      .prepare(
        "SELECT thread_id,display_title,cwd,project_id,source_recency_at FROM local_thread_catalog WHERE host_id='local' AND missing_candidate=0 ORDER BY source_recency_at DESC,source_created_at DESC,thread_id"
      )
      .all()
      .map((r) => ({
        id: text(r.thread_id),
        title: text(r.display_title) || text(r.thread_id),
        project: text(r.cwd),
        native: text(r.project_id),
        updated: Number(r.source_recency_at) * 1000,
        archived: false
      }))
  )
  if (!rows) {
    return null
  }
  const settings = await queryCodexSnapshot(join(root, '.codex-global-state.sqlite'), (db) => {
    const result = new Map<string, unknown>()
    const query = db.prepare("SELECT value FROM settings WHERE scope='global' AND key=?")
    for (const key of keys) {
      const value = query.get(key)?.value
      if (typeof value === 'string') {
        result.set(key, JSON.parse(value))
      }
    }
    return result
  })
  const prefs = settings ?? new Map()
  return { ...layout(prefs), rows, withProjects: (raw: unknown) => liveProjectLayout(prefs, raw) }
}
