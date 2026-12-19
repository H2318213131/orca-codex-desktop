import type {
  LocalCodexActivity,
  LocalCodexThread
} from '../../shared/ai-vault/contracts/local-codex-history'
import { loadedThreadIds, readBounded } from '../codex/structured/threads/codex-kept-loaded-threads'
import type { Call } from './local-codex-connection'
import { nativeActivity } from './local-codex-native-page'
import {
  checkedThread,
  directory,
  rememberDesktopSide,
  trackedDesktopSides,
  uuid,
  verify
} from './local-codex-verified'
import { asRecord } from './parsing/session-record-fields'

type Candidate = { id: string; parent: string; persistent: boolean; title?: string }

export async function appendDesktopSides(
  home: string,
  call: Call,
  threads: LocalCodexThread[],
  pins: { id: string; parent: string; title: string }[],
  activityFor?: (
    id: string,
    status: Record<string, unknown>,
    updated: number,
    side: boolean
  ) => Promise<LocalCodexActivity>
) {
  const catalog = new Map(threads.map((t) => [t.id, t]))
  const candidates = new Map<string, Candidate>()
  for (const pin of pins) {
    candidates.set(pin.id, { ...pin, persistent: true })
  }
  await loadedThreadIds(
    {
      request: async (_, params) => {
        const result = await call('thread/loaded/list', params ?? {})
        for (const entry of Array.isArray(result.sides) ? result.sides : []) {
          const { id, parent } = asRecord(entry) ?? {}
          if (typeof id === 'string' && typeof parent === 'string' && !candidates.has(id)) {
            candidates.set(id, { id, parent, persistent: true })
          }
        }
        return result
      }
    },
    5000
  ).catch(() => undefined)
  for (const side of trackedDesktopSides(home)) {
    if (!candidates.has(side.id)) {
      candidates.set(side.id, side)
    }
  }
  const owners = new Map<string, ReturnType<typeof verify>>()
  const rows = await readBounded(
    [...candidates.values()],
    4,
    Date.now() + 5000,
    async ({ id, parent, title, persistent }) => {
      const owner = catalog.get(parent)
      if (
        !owner ||
        owner.access ||
        owner.archived ||
        owner.sideParent ||
        catalog.has(id) ||
        !uuid.test(id)
      ) {
        return undefined
      }
      try {
        const check = owners.get(parent) ?? verify(home, parent, call)
        owners.set(parent, check)
        const { thread } = await check
        const cwd = directory(thread?.cwd)
        const raw = asRecord(
          (await call('thread/read', { threadId: id, includeTurns: false })).thread
        )
        if (
          !cwd ||
          !raw ||
          raw.forkedFromId !== parent ||
          (persistent ? raw.ephemeral || raw.attachedToThreadId !== parent : raw.ephemeral !== true)
        ) {
          return undefined
        }
        const { status, updated } = checkedThread({ id, project: cwd, updated: owner.updated }, raw)
        rememberDesktopSide(id, { home, parent, cwd, persistent, tracked: true })
        return {
          id,
          sideParent: parent,
          group: owner.group,
          project: owner.project,
          updated,
          title: title || (typeof raw.name === 'string' && raw.name) || owner.title || 'Side chat',
          pinned: title !== undefined,
          archived: false,
          activity: activityFor
            ? await activityFor(id, status, updated, true)
            : nativeActivity(status, null, updated)
        }
      } catch {
        return undefined
      }
    }
  )
  for (const row of rows) {
    if (row) {
      threads.push(row)
    }
  }
}
