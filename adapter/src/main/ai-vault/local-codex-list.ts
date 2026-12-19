import type {
  LocalCodexThread,
  LocalCodexList
} from '../../shared/ai-vault/contracts/local-codex-history'
import { desktopCatalog } from './local-codex-catalog'
import { createActivityReader, unknownActivity } from './local-codex-activity'

import { header, titles, unavailable, type FileEntry } from './local-codex-files'

export function createLocalList(allowCatalogRead: boolean) {
  const activity = createActivityReader()
  const cache = new Map<string, Awaited<ReturnType<typeof header>>>()
  return async (
    root: string,
    scan: { files: Map<string, FileEntry>; skipped: number }
  ): Promise<LocalCodexList> => {
    const desktop = await desktopCatalog(root)
    const indexed = new Set(desktop?.rows.map((row) => row.id))
    const revisions = new Set(Array.from(scan.files.values(), (file) => file.revision))
    for (const key of cache.keys()) {
      if (!revisions.has(key)) {
        cache.delete(key)
      }
    }
    async function metadata(id: string) {
      const file = scan.files.get(id)
      if (!file) {
        throw unavailable()
      }
      const result = cache.get(file.revision) ?? (await header(file))
      cache.set(file.revision, result)
      return result
    }
    async function access(id: string): Promise<LocalCodexThread['access']> {
      if (allowCatalogRead && indexed.has(id)) {
        try {
          return (await metadata(id)).owner === id ? undefined : 'unavailable'
        } catch {
          return 'unavailable'
        }
      }
      const seen = new Set<string>()
      try {
        while (id) {
          if (seen.has(id) || seen.size >= 128) {
            return 'unavailable'
          }
          seen.add(id)
          const meta = await metadata(id)
          if (meta.restricted) {
            return 'restricted'
          }
          id = meta.parent
        }
        return undefined
      } catch {
        return 'unavailable'
      }
    }
    const threads: LocalCodexThread[] =
      desktop?.rows.map(({ native, ...row }) => desktop.place(row, native)) ?? []
    const pending = [...threads]
    const fallback = [...scan.files].filter(
      ([id, file]) => !indexed.has(id) && (!desktop || file.archived)
    )
    const names = fallback.length
      ? await titles(root).catch(() => new Map<string, string>())
      : new Map<string, string>()
    const logs: LocalCodexThread[] = []
    let skipped = scan.skipped
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let row = pending.pop(); row; row = pending.pop()) {
          const status = await access(row.id)
          if (status) {
            row.access = status
          } else {
            const file = scan.files.get(row.id)
            if (file) {
              row.activity = await activity(file).catch(() => unknownActivity)
            }
          }
        }
        for (let next = fallback.pop(); next; next = fallback.pop()) {
          const [id, file] = next
          try {
            const meta = await metadata(id)
            if (meta.owner !== id || (await access(id))) {
              skipped++
              continue
            }
            const row = {
              id,
              project: meta.project,
              title: names.get(id) || meta.title || id,
              activity: await activity(file),
              archived: file.archived,
              updated: file.updated
            }
            logs.push(desktop ? desktop.place(row) : row)
          } catch {
            skipped++
          }
        }
      })
    )
    logs.sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id))
    return {
      threads: [...threads, ...logs],
      projects: desktop?.projects ?? [],
      desktop: !!desktop,
      skipped
    }
  }
}
