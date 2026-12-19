import { readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import * as z from 'zod'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { compactRule, defaultRule } from '../../shared/ai-vault/local-codex-auto'
import type {
  DesktopAction,
  DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'
import {
  visibleCodexState,
  type LocalCodexList
} from '../../shared/ai-vault/contracts/local-codex-history'
import { settings, verify } from './local-codex-verified'
import { compact, isCompacting } from './local-codex-compaction'
import { isCodexArchived } from './local-codex-layout'

const schema = lazyZodSchema(() =>
  z.object({ global: compactRule, overrides: z.record(z.uuid(), compactRule) })
)
type Config = z.infer<typeof schema>
type Presence = {
  at: number
  drafts: Set<string>
  attempted?: string
  skipped?: string
  turn?: string
}
const opened = new Map<string, Presence>()
let config: Config | undefined
let writing = false
let running = false
let changedAt = 0
const file = () => join(getAppEnvironment().getPath('userData'), 'codex-idle-compact.json')
async function load() {
  if (config) {
    return config
  }
  let initial: Config
  try {
    initial = schema.parse(JSON.parse(await readFile(file(), 'utf8')))
  } catch (e) {
    if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT')) {
      throw e
    }
    initial = { global: defaultRule, overrides: {} }
  }
  return (config ??= initial)
}

export function observeCodexInput(id: string, source: string, draft: boolean, turn?: string) {
  const p: Presence = opened.get(id) ?? { at: 0, drafts: new Set() }
  p.at = Date.now()
  if (draft) {
    p.drafts.add(source)
  } else {
    p.drafts.delete(source)
  }
  if (turn) {
    p.turn = turn
  }
  opened.delete(id)
  opened.set(id, p)
  if (opened.size > 512) {
    opened.delete(opened.keys().next().value!)
  }
}

export async function configureCompact(
  action: Extract<DesktopAction, { kind: 'autoCompact' }>
): Promise<DesktopResult> {
  if (writing) {
    return { status: 'busy' }
  }
  writing = true
  try {
    const current = await load()
    const { id, change } = action
    if (change) {
      const next = { global: current.global, overrides: { ...current.overrides } }
      if (change.scope === 'global') {
        next.global = change.rule
      } else if (change.rule) {
        next.overrides[id] = change.rule
      } else {
        delete next.overrides[id]
      }
      await writeFile(`${file()}.tmp`, JSON.stringify(next), { mode: 0o600 })
      await rename(`${file()}.tmp`, file())
      config = next
      if (change.scope === 'global') {
        changedAt = Date.now()
      } else {
        const p = opened.get(id)
        if (p) {
          p.at = Date.now()
        }
      }
    }
    const saved = config ?? current
    return {
      status: 'ok',
      preferences: { global: saved.global, override: saved.overrides[id] ?? null }
    }
  } finally {
    writing = false
  }
}

export function idleTurn(
  row: LocalCodexList['threads'][number],
  p: Presence,
  now: number,
  seconds: number,
  since: number
) {
  const activity = row.activity
  const state = visibleCodexState(activity)
  if (
    row.archived ||
    row.access ||
    !activity ||
    activity.compacting ||
    activity.compacted ||
    p.drafts.size ||
    (state !== 'done' && state !== 'idle')
  ) {
    return
  }
  const turn = activity.lifecycle?.turnId ?? p.turn
  if (!turn || turn === p.attempted) {
    return
  }
  if (now - Math.max(since, p.at, activity.at ?? row.updated, row.updated) < seconds * 1000) {
    return
  }
  return turn
}

// The catalog poll serializes background checks. Never resume a closed thread or resend an uncertain request.
export async function compactIdle(list: LocalCodexList) {
  if (!list.desktop || running || !opened.size) {
    return
  }
  running = true
  try {
    const prefs = await load()
    for (const row of list.threads) {
      const id = row.id
      const p = opened.get(id)
      const rule = prefs.overrides[id] ?? prefs.global
      if (!rule.enabled || !p || isCompacting(id)) {
        continue
      }
      const eligible = () =>
        !writing && prefs === config && opened.get(id) === p
          ? idleTurn(row, p, Date.now(), rule.seconds, prefs.overrides[id] ? 0 : changedAt)
          : undefined
      const turn = eligible()
      const key = JSON.stringify([turn, rule])
      if (!turn || p.skipped === key) {
        continue
      }
      const cfg = settings()
      const peer = await cfg.connect()
      try {
        const { status } = await verify(cfg.home, id, peer.call)
        if (
          status.type !== 'idle' ||
          (await isCodexArchived(id)) ||
          (row.sideParent && (await isCodexArchived(row.sideParent)))
        ) {
          continue
        }
        if (eligible() !== turn) {
          continue
        }
        p.attempted = turn
        const result = await compact(id, turn, peer.call, rule)
        if (result.status === 'unavailable' || result.status === 'stale') {
          p.skipped = key
          p.attempted = undefined
        }
        if (result.status === 'busy') {
          p.at = Date.now()
          p.attempted = undefined
        }
      } finally {
        peer.close()
      }
      break
    }
  } finally {
    running = false
  }
}
