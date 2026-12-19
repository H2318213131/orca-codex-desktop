import type { CompactRule } from '../../shared/ai-vault/local-codex-auto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import type { DesktopResult } from '../../shared/ai-vault/contracts/local-codex-actions'
import { asRecord } from './parsing/session-record-fields'
import { settings, uuid, verify } from './local-codex-verified'
import type { Call } from './local-codex-connection'

type Sizes = { before?: number; after?: number }
const pending = new Set<string>()
const live = new Map<string, { turn: string; before?: number; spent?: number }>()
const saved = new Map<string, Sizes>()
const count = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined
const folder = () => join(getAppEnvironment().getPath('userData'), 'local-codex-compactions')
const keyFor = (id: string, turn: string) => `${id}-${turn}`
export function isCompacting(id: string) {
  return pending.has(id)
}
async function record(id: string, turn: string, value: Sizes) {
  const key = keyFor(id, turn)
  saved.set(key, value)
  await mkdir(folder(), { recursive: true, mode: 0o700 })
  await writeFile(join(folder(), `${key}.json`), JSON.stringify(value), { mode: 0o600 })
}
export async function observeCompaction(
  id: string,
  turn: Record<string, unknown> | null,
  result: Record<string, unknown>
) {
  if (!uuid.test(id) || pending.has(id) || typeof turn?.id !== 'string' || !uuid.test(turn.id)) {
    return
  }
  const info = asRecord(result.presentation)
  const prev = live.get(id)
  if (turn.compacting === true) {
    if (prev?.turn !== turn.id) {
      live.set(id, { turn: turn.id, before: count(info?.used), spent: count(info?.spent) })
    }
    return
  }
  if (!prev) {
    return
  }
  live.delete(id)
  if (prev.turn !== turn.id || !Array.isArray(result.data)) {
    return
  }
  const last = asRecord(result.data[0])
  if (last?.turnId !== turn.id || asRecord(last.item)?.type !== 'contextCompaction') {
    return
  }
  await record(id, turn.id, {
    before: prev.before,
    after: prev.spent === count(info?.spent) ? count(info?.used) : undefined
  }).catch(() => undefined)
}
export async function compactionSizes(id: string, data: unknown) {
  const sizes = new Map<string, Sizes>()
  for (const raw of Array.isArray(data) ? data : []) {
    const row = asRecord(raw),
      turn = row?.turnId
    if (
      asRecord(row?.item)?.type !== 'contextCompaction' ||
      typeof turn !== 'string' ||
      !uuid.test(turn) ||
      !uuid.test(id)
    ) {
      continue
    }
    const key = keyFor(id, turn)
    let value = saved.get(key)
    if (!value) {
      try {
        const parsed = asRecord(JSON.parse(await readFile(join(folder(), `${key}.json`), 'utf8')))
        value = { before: count(parsed?.before), after: count(parsed?.after) }
      } catch {
        value = {}
      }
      saved.set(key, value)
    }
    sizes.set(turn, value)
  }
  return sizes
}
async function follow(id: string, previous: string, before: number | undefined) {
  const cfg = settings()
  const deadline = Date.now() + 10 * 60_000
  let settled = 0
  let observed: string | undefined
  while (Date.now() < deadline) {
    await delay(900)
    try {
      const peer = await cfg.connect()
      try {
        await verify(cfg.home, id, peer.call)
        const report = await peer.call('compactStatus', { threadId: id })
        const turn = report.turnId
        if (typeof turn !== 'string' || !uuid.test(turn) || (turn === previous && !report.itemId)) {
          continue
        }
        if (observed && observed !== turn) {
          return
        }
        observed = turn
        if (report.state === 'failed' || report.state === 'interrupted') {
          return
        }
        if (
          report.state === 'completed' &&
          (!report.itemId || report.used === before) &&
          ++settled > 5
        ) {
          if (report.itemId) {
            await record(id, turn, { before })
          }
          return
        }
        if (report.state !== 'completed' || !report.itemId || report.used === before) {
          continue
        }
        await record(id, turn, { before, after: count(report.used) })
        return
      } finally {
        peer.close()
      }
    } catch {
      continue
    }
  }
}
export async function compact(
  id: string,
  turnId: string,
  call: Call,
  auto?: CompactRule
): Promise<DesktopResult> {
  if (pending.has(id)) {
    return { status: 'busy' }
  }
  pending.add(id)
  let accepted = false
  try {
    const result = await call('compact', { threadId: id, turnId, ...(auto ? { auto } : {}) })
    if (result.status !== 'ok') {
      return {
        status:
          result.status === 'stale' ? 'stale' : result.status === 'busy' ? 'busy' : 'unavailable'
      }
    }
    if (result.alreadyCompacted === true) {
      return { status: 'ok', alreadyCompacted: true }
    }
    accepted = true
    void follow(id, turnId, count(result.before))
      .catch(() => undefined)
      .finally(() => pending.delete(id))
    return { status: 'ok' }
  } finally {
    if (!accepted) {
      pending.delete(id)
    }
  }
}
