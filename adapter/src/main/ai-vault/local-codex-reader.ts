import { createContextWarningObserver } from './local-codex-context-warning'
import { codexThreadGoalState } from '../codex/structured/journal/codex-goal-journal-rows'
import { compactionSizes, isCompacting, observeCompaction } from './local-codex-compaction'
import { readModels } from './local-codex-model'
import { desktopPreviews, imageProject } from './local-codex-previews'
import { historyWindows } from './local-codex-outline'
import type {
  LocalCodexActivity,
  LocalCodexCursor,
  LocalCodexThread,
  LocalCodexChange
} from '../../shared/ai-vault/contracts/local-codex-history'
import { desktopCatalog, desktopThreadIds, type CatalogReader } from './local-codex-catalog'
import { appendDesktopSides } from './local-codex-pinned-sides'
import { unavailable } from './local-codex-files'
import { organize, organized } from './local-codex-layout'
import { createWorkspaceLookup } from './local-codex-worktree'
import { lastTurn, nativeActivity, projectPage, catalogActivity } from './local-codex-native-page'
import {
  directory,
  settings,
  uuid,
  idleQueue,
  desktopSide,
  verify,
  checkedThread as checked
} from './local-codex-verified'
import { asRecord } from './parsing/session-record-fields'

export function createDesktopReader(config = settings, catalog: CatalogReader = desktopCatalog) {
  const contextWarnings = createContextWarningObserver()
  const previous = new Map<
    string,
    { activity: LocalCodexActivity; updated: number; retry: boolean }
  >()
  const { cursors, remember, historyWindow, image } = historyWindows(config, catalog, checked)
  const withWorkspaces = createWorkspaceLookup()
  async function snapshot() {
    const cfg = config(),
      index = await catalog(cfg.home)
    if (!index) {
      throw unavailable()
    }
    const peer = await cfg.connect()
    try {
      const live = index.withProjects?.(await peer.call('projects', {}).catch(() => null))
      const layout = live ?? index
      const found = new Map<string, unknown>()
      for (let i = 0; i < index.rows.length; i += 80) {
        const includedThreadIds = index.rows
          .slice(i, i + 80)
          .map((r) => r.id)
          .filter((id) => uuid.test(id))
        if (!includedThreadIds.length) {
          continue
        }
        const result = await peer.call('thread/list', {
          currentAccountOnly: false,
          includedThreadIds,
          modelProviders: [],
          archived: false,
          limit: 100
        })
        if (!Array.isArray(result.data)) {
          throw unavailable()
        }
        for (const raw of result.data) {
          const id = asRecord(raw)?.id
          if (typeof id === 'string') {
            found.set(id, raw)
          }
        }
      }
      type Status = ReturnType<typeof checked>['status']
      async function activityFor(id: string, status: Status, updated: number, side = false) {
        const old = previous.get(id)
        const active = status.type === 'active'
        const wasActive = old && ['working', 'waiting', 'permission'].includes(old.activity.state)
        const changed = old && (old.retry || old.updated !== updated)
        let retry = false
        let activity = nativeActivity(status, null, updated)
        if (status.type !== 'systemError') {
          if (
            active ||
            wasActive ||
            changed ||
            updated > Date.now() - 15000 ||
            (!old && (side || updated > Date.now() - 60000))
          ) {
            const turn = await lastTurn(peer.call, id).catch(() => {
              retry = true
              return null
            })
            activity = catalogActivity(status, turn, updated, old?.activity)
          } else if (old) {
            activity = old.activity
          }
        }

        activity = { ...activity, compacting: isCompacting(id) }
        previous.set(id, { activity, updated, retry })
        return activity
      }
      const threads: LocalCodexThread[] = []
      const directories = new Map<string, string>()
      for (const row of index.rows) {
        const placed = layout.place(row, row.native)
        try {
          if (!uuid.test(row.id)) {
            throw unavailable()
          }
          const raw =
            found.get(row.id) ??
            (await peer.call('thread/read', { threadId: row.id, includeTurns: false })).thread
          const { status, updated } = checked(row, raw)
          directories.set(row.id, row.project)
          const activity = await activityFor(row.id, status, updated)
          const title = asRecord(raw)?.name
          if (typeof title === 'string' && title.trim()) {
            placed.title = title
          }
          threads.push({ ...placed, activity })
        } catch {
          threads.push({ ...placed, access: 'unavailable' })
        }
      }
      await appendDesktopSides(cfg.home, peer.call, threads, live?.pinnedSides ?? [], activityFor)
      const visible = new Set(threads.map((t) => t.id))
      for (const id of previous.keys()) {
        if (!visible.has(id)) {
          previous.delete(id)
        }
      }
      return {
        catalog: { projects: layout.projects, threads, desktop: true, skipped: 0 },
        directories
      }
    } finally {
      peer.close()
    }
  }
  let pending: ReturnType<typeof snapshot> | undefined
  function list() {
    pending ??= snapshot().finally(() => {
      setTimeout(() => {
        pending = undefined
      }, 900).unref()
    })
    return pending
  }
  async function read(id: string, cursor?: LocalCodexCursor) {
    if (typeof id !== 'string' || !uuid.test(id)) {
      throw unavailable()
    }
    const warningRead = contextWarnings.begin()
    const entry = cursor && cursors.get(cursor.before)
    if (
      cursor !== undefined &&
      (!entry || entry.id !== id || typeof cursor.revision !== 'string')
    ) {
      throw unavailable()
    }
    const cfg = config(),
      side = desktopSide(cfg.home, id)
    const index = await catalog(cfg.home)
    const source = index?.rows.find((r) => r.id === (side?.parent ?? id))
    const row = side && source ? { ...source, id, title: 'Side chat' } : source
    if (!row) {
      throw unavailable()
    }
    const peer = await cfg.connect()
    try {
      const thread = side
        ? (await verify(cfg.home, id, peer.call)).thread
        : asRecord((await peer.call('thread/read', { threadId: id, includeTurns: false })).thread)
      const { status, updated } = checked(row, thread)
      const [turn, result, catalogOptions] = await Promise.all([
        lastTurn(peer.call, id, status.type === 'active' && !cursor, !cursor),
        peer.call('thread/items/list', {
          threadId: id,
          limit: 60,
          sortDirection: 'desc',
          ...(entry ? { cursor: entry.cursor } : {})
        }),
        !cursor && thread
          ? readModels(peer.call, id, thread).catch(() => ({
              models: [],
              modelStatus: 'unavailable' as const
            }))
          : undefined
      ])
      const waiting =
        !cursor &&
        status.type === 'idle' &&
        catalogOptions?.modelStatus !== 'restricted' &&
        !!catalogOptions
          ? await idleQueue(id).catch(() => undefined)
          : undefined
      const previews = await desktopPreviews(id, row.project, cfg.home, result, entry?.cursor, () =>
        imageProject(index, side?.parent ?? id, row.project, peer.call)
      )
      const goal =
        !cursor && catalogOptions?.models.length
          ? await peer.call('goalRead', { threadId: id }).catch(() => undefined)
          : undefined
      if (goal && result.presentation) {
        const state = codexThreadGoalState('thread/goal/updated', goal)
        if (goal.goal === null || state?.state === 'set') {
          result.presentation = {
            ...asRecord(result.presentation),
            goal: state?.state === 'set' ? state.goal : null
          }
        }
      }
      if (
        (side && desktopSide(cfg.home, id) !== side) ||
        !(await catalog(cfg.home))?.rows.some(
          (r) => r.id === (side?.parent ?? id) && directory(r.project) === directory(row.project)
        )
      ) {
        throw unavailable()
      }

      if (!cursor) {
        await observeCompaction(id, turn, result)
      }
      const activity = {
        ...catalogActivity(status, turn, updated, previous.get(id)?.activity),
        compacting: isCompacting(id) || turn?.compacting === true
      }
      if (thread && catalogOptions?.models.length) {
        result.presentation = {
          ...asRecord(result.presentation),
          model: thread.model,
          effort: thread.effort
        }
      }
      const projected = projectPage(
        result,
        activity,
        turn,
        previews,
        catalogOptions,
        await compactionSizes(id, result.data),
        typeof thread?.name === 'string' && thread.name ? thread.name : row.title,
        waiting
      )
      const page = projected.page
      if (!cursor) {
        contextWarnings.apply(
          id,
          page,
          warningRead,
          turn?.previousTurnId,
          turn?.hasUserPrompt === true
        )
      }
      if (cursor) {
        page.revision = cursor.revision
      }
      page.older = remember(id, result.nextCursor, page.revision)
      return projected
    } finally {
      peer.close()
    }
  }
  return {
    historyWindow,
    image,
    async list() {
      const { catalog, directories } = await list()
      const result = await organized(catalog)
      return result.workspaceView ? withWorkspaces(result, directories) : result
    },
    async organize(change: LocalCodexChange) {
      await organize((await list()).catalog, change)
    },
    async desktopUrl(id: string) {
      if (!uuid.test(id) || !(await desktopThreadIds(config().home))?.has(id)) {
        throw unavailable()
      }
      return `codex://threads/${id}`
    },
    async read(id: string, cursor?: LocalCodexCursor) {
      return (await read(id, cursor)).page
    },
    async questionState(id: string) {
      const { page, questions } = await read(id)
      return { activity: page.activity, questions }
    },
    async sync(id: string, revision: string) {
      const { page } = await read(id)
      return revision === page.revision
        ? { activity: page.activity }
        : { activity: page.activity, page: { ...page, appendedFrom: revision } }
    }
  }
}
const shared = createDesktopReader()
export function localCodexHistory() {
  return shared
}
