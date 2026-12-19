import type { Interaction } from '../../shared/ai-vault/contracts/local-codex-questions'
import { isAbsolute, join, resolve } from 'node:path'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { desktopCatalog } from './local-codex-catalog'
import { acquireDesktopPeer, type Call } from './local-codex-connection'
import { unavailable } from './local-codex-files'
import { asRecord } from './parsing/session-record-fields'

export const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
export function directory(value: unknown) {
  if (typeof value !== 'string' || !isAbsolute(value)) {
    return null
  }
  const path = resolve(value.replace(/^\\\\\?\\/, ''))
  return process.platform === 'win32' ? path.toLowerCase() : path
}

export function settings() {
  const home = process.env.ORCA_LOCAL_CODEX_HISTORY_HOME
  const port = Number(process.env.ORCA_LOCAL_CODEX_DESKTOP_PORT)
  if (
    process.platform !== 'win32' ||
    !home ||
    !port ||
    process.env.ORCA_LOCAL_CODEX_CATALOG_READ !== '1'
  ) {
    throw unavailable()
  }
  const app = getAppEnvironment()
  const verifier = join(app.getAppPath(), '..', 'scripts', 'native-codex', 'verify.ps1')
  return {
    home,
    receipts: join(app.getPath('userData'), 'local-codex-receipts'),
    connect: () => acquireDesktopPeer(verifier, port)
  }
}

type Thread = { id: string; project: string; updated: number }
export function checkedThread(row: Thread, value: unknown) {
  const thread = asRecord(value),
    status = asRecord(thread?.status)
  const cwd = directory(row.project)
  if (
    !cwd ||
    thread?.id !== row.id ||
    directory(thread.cwd) !== cwd ||
    thread.parentThreadId ||
    asRecord(thread.source)?.subAgent ||
    thread.archived === true ||
    !status
  ) {
    throw unavailable()
  }
  return {
    status,
    updated: typeof thread.updatedAt === 'number' ? thread.updatedAt * 1000 : row.updated
  }
}

type Side = { home: string; parent: string; cwd: string; persistent: boolean; tracked?: boolean }
const sides = new Map<string, Side>()
export function trackedDesktopSides(home: string) {
  return Array.from(sides, ([id, side]) => ({ id, ...side })).filter(
    (side) => side.home === home && side.tracked
  )
}
export function desktopSide(home: string, id: string) {
  const side = sides.get(id)
  return side?.home === home ? side : undefined
}
export function rememberDesktopSide(id: string, side: Side) {
  if (!uuid.test(id) || !uuid.test(side.parent) || side.parent === id || sides.has(side.parent)) {
    throw unavailable()
  }
  const old = sides.get(id)
  if (
    old &&
    (old.parent !== side.parent ||
      old.home !== side.home ||
      old.cwd !== side.cwd ||
      old.persistent !== side.persistent)
  ) {
    throw unavailable()
  }
  if (old) {
    if (side.tracked) {
      old.tracked = true
    }
    return
  }
  if (sides.size >= 256) {
    sides.delete(sides.keys().next().value!)
  }
  sides.set(id, side)
}
export async function verify(home: string, id: string, call: Call) {
  if (!uuid.test(id)) {
    throw unavailable()
  }
  const side = desktopSide(home, id)
  const owner = side?.parent ?? id
  const listed = await call('thread/list', {
    currentAccountOnly: true,
    includedThreadIds: [owner],
    modelProviders: [],
    archived: false,
    limit: 1
  })
  const row = Array.isArray(listed.data) ? asRecord(listed.data[0]) : null
  if (!row || row.id !== owner || row.parentThreadId || asRecord(row.source)?.subAgent) {
    throw unavailable()
  }
  const current = (await desktopCatalog(home))?.rows.find((item) => item.id === owner)
  const cwd = directory(current?.project)
  if (!cwd || directory(row.cwd) !== cwd) {
    throw unavailable()
  }
  const check = (value: unknown) => {
    const thread = asRecord(value)
    if (
      !thread ||
      thread.id !== id ||
      (side &&
        (desktopSide(home, id) !== side ||
          side.cwd !== cwd ||
          thread.forkedFromId !== owner ||
          (side.persistent ? thread.attachedToThreadId !== owner : thread.ephemeral !== true))) ||
      thread.parentThreadId ||
      thread.archived === true ||
      asRecord(thread.source)?.subAgent ||
      directory(thread.cwd) !== cwd
    ) {
      throw unavailable()
    }
    const status = asRecord(thread.status)
    if (!status) {
      throw unavailable()
    }
    return status
  }
  const thread = asRecord((await call('thread/read', { threadId: id, includeTurns: false })).thread)
  const status = check(thread)
  return { status, check, thread }
}

export async function latest(call: Call, id: string) {
  const result = await call('thread/turns/list', {
    threadId: id,
    sortDirection: 'desc',
    itemsView: 'summary',
    limit: 1
  })
  const turn = Array.isArray(result.data) ? asRecord(result.data[0]) : null
  if (!turn || typeof turn.id !== 'string' || !uuid.test(turn.id)) {
    throw unavailable()
  }
  return { id: turn.id, status: turn.status }
}

type RequestId = string | number
type UserInputReply = { answers: Record<string, { answers: string[] }> }
type PickerReply = { action: 'submit'; selectedOptions: string[]; freeformAnswer: string | null }
export type VerifiedLocalCodex = {
  turnId: string
  getQueue?: () => Promise<Interaction['queue']>
  getRequests: () => Promise<Record<string, unknown>[]>
  replyDecision?: (requestId: RequestId, expected: string, response: unknown) => Promise<boolean>
  replyWithUserInputResponse: (requestId: RequestId, response: UserInputReply) => Promise<boolean>
  replyWithOptionPickerResponse: (requestId: RequestId, response: PickerReply) => Promise<boolean>
}

export async function withVerifiedLocalCodex<T>(
  id: string,
  expectedTurnId: string | undefined,
  callback: (peer: VerifiedLocalCodex) => Promise<T>
): Promise<T> {
  const config = settings()
  const peer = await config.connect()
  try {
    const { status } = await verify(config.home, id, peer.call)
    if (status.type !== 'active') {
      throw unavailable()
    }
    const turn = await latest(peer.call, id)
    if (
      turn.status !== 'inProgress' ||
      (expectedTurnId !== undefined && turn.id !== expectedTurnId)
    ) {
      throw unavailable()
    }
    const target = { threadId: id, turnId: turn.id }
    const reply = async (
      method: 'answer' | 'option',
      requestId: RequestId,
      response: UserInputReply | PickerReply
    ) => {
      if (expectedTurnId !== turn.id) {
        throw unavailable()
      }
      const result = await peer.call(method, { ...target, requestId, response })
      return result.dispatched === true
    }
    return await callback({
      turnId: turn.id,
      async replyDecision(requestId, expected, response) {
        if (expectedTurnId !== turn.id) {
          throw unavailable()
        }
        const result = await peer.call('decision', { ...target, requestId, expected, response })
        return result.dispatched === true
      },
      getQueue: () =>
        readQueue(
          peer.call,
          id,
          Array.isArray(status.activeFlags) && !status.activeFlags.length ? turn.id : undefined
        ),
      async getRequests() {
        const { requests } = await peer.call('requests', target)
        if (!Array.isArray(requests)) {
          throw unavailable()
        }
        return requests.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
      },
      replyWithUserInputResponse: (requestId, response) => reply('answer', requestId, response),
      replyWithOptionPickerResponse: (requestId, response) => reply('option', requestId, response)
    })
  } finally {
    peer.close()
  }
}
async function readQueue(call: Call, id: string, turnId?: string): Promise<Interaction['queue']> {
  const result = await call('thread/queue/list', { threadId: id })
  if (!Array.isArray(result.data)) {
    return []
  }
  return result.data.flatMap((item) => {
    const row = asRecord(item)
    if (typeof row?.messageId !== 'string' || typeof row.text !== 'string' || !row.text.trim()) {
      return []
    }
    return [
      {
        messageId: row.messageId,
        text: row.text,
        editable: row.editable === true,
        revision: typeof row.revision === 'string' ? row.revision : undefined,
        turnId: row.steerable === true ? turnId : undefined
      }
    ]
  })
}
export async function idleQueue(id: string) {
  const cfg = settings(),
    peer = await cfg.connect()
  try {
    await verify(cfg.home, id, peer.call)
    return await readQueue(peer.call, id)
  } finally {
    peer.close()
  }
}
