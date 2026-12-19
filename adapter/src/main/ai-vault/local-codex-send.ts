import { createHash } from 'node:crypto'
import { MAX_TEXT_BYTES, unhandledCodexCommand } from '../../shared/ai-vault/local-codex-commands'
import { mkdir, readFile, writeFile, appendFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  LocalCodexAction,
  LocalCodexSendResult
} from '../../shared/ai-vault/contracts/local-codex-history'
import type { Call, DesktopPeer } from './local-codex-connection'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../shared/agent-session/agent-session-attachments'
import { CLIPBOARD_IMAGE_MAX_BASE64_CHARS } from '../../shared/clipboard/clipboard-image'
import { unavailable } from './local-codex-files'
import { asRecord } from './parsing/session-record-fields'
import { directory, latest, settings, uuid, verify } from './local-codex-verified'
export { withVerifiedLocalCodex, type VerifiedLocalCodex } from './local-codex-verified'

type Dispatch =
  | { method: 'turn/start' | 'thread/queue/add' }
  | { method: 'turn/steer' | 'turn/interrupt' | 'continueInterrupted'; turnId: string }
async function decide(
  home: string,
  id: string,
  action: LocalCodexAction | undefined,
  call: Call,
  expectedCwd?: string
): Promise<Dispatch> {
  const verified = await verify(home, id, call)
  if (expectedCwd && directory(verified.thread?.cwd) !== expectedCwd) {
    throw unavailable()
  }
  if (action?.mode === 'queue') {
    return { method: 'thread/queue/add' }
  }
  let status = verified.status
  if (action?.mode === 'continue') {
    if (status.type !== 'idle' && status.type !== 'notLoaded') {
      throw unavailable()
    }
    const turn = await latest(call, id)
    if (turn.id !== action.turnId || turn.status !== 'interrupted') {
      throw unavailable()
    }
    return { method: 'continueInterrupted', turnId: turn.id }
  }
  if (status.type === 'notLoaded' && (!action || action.mode === 'start')) {
    status = verified.check(
      (await call('thread/resume', { threadId: id, excludeTurns: true })).thread
    )
  }
  if (status.type === 'idle') {
    if (action) {
      if (action.mode !== 'start') {
        throw unavailable()
      }
      const turn = await latest(call, id)
      if (turn.id !== action.turnId || turn.status !== 'completed') {
        throw unavailable()
      }
    }
    return { method: 'turn/start' }
  }
  if (status.type !== 'active' || action?.mode === 'start') {
    throw unavailable()
  }
  const turn = await latest(call, id)
  if (turn.status !== 'inProgress' || (action && turn.id !== action.turnId)) {
    throw unavailable()
  }
  if (action?.mode === 'interrupt') {
    return { method: 'turn/interrupt', turnId: turn.id }
  }
  if (!Array.isArray(status.activeFlags) || status.activeFlags.length) {
    throw unavailable()
  }
  return { method: 'turn/steer', turnId: turn.id }
}

async function dispatch(
  call: Call,
  target: Dispatch,
  id: string,
  request: string,
  text: string,
  images: string[],
  onTurn?: (id: string) => void
): Promise<LocalCodexSendResult> {
  if (target.method === 'turn/interrupt') {
    await call(target.method, { threadId: id, turnId: target.turnId })
    return 'stopping'
  }
  const params = {
    threadId: id,
    clientUserMessageId: request,
    input: [
      ...images.map((url) => ({ type: 'image', url })),
      ...(text.trim() ? [{ type: 'text', text, text_elements: [] }] : [])
    ]
  }
  if (target.method === 'turn/steer') {
    const reply = await call(target.method, { ...params, expectedTurnId: target.turnId })
    return reply.turnId === target.turnId ? 'steered' : 'unknown'
  }
  if (target.method === 'turn/start') {
    const turn = asRecord((await call(target.method, params)).turn)
    if (typeof turn?.id !== 'string' || !uuid.test(turn.id)) {
      return 'unknown'
    }
    onTurn?.(turn.id)
    return 'started'
  }
  const queued = asRecord((await call(target.method, params)).queuedSubmission)
  const matches =
    queued?.matchesInput === true || JSON.stringify(queued?.input) === JSON.stringify(params.input)
  return typeof queued?.id === 'string' &&
    queued.id &&
    queued.clientUserMessageId === request &&
    (queued.threadId === undefined || queued.threadId === id) &&
    matches
    ? 'queued'
    : 'unknown'
}

export function createDesktopSender(
  home: string,
  receipts: string,
  connect: () => Promise<DesktopPeer>,
  binding?:
    | { cwd: string; check: () => void; onTurn: (id: string) => void }
    | { cwd: string; startOnly: true }
) {
  return async (
    id: string,
    request: string,
    text: string,
    action?: LocalCodexAction,
    images: string[] = []
  ): Promise<LocalCodexSendResult> => {
    if (
      typeof id !== 'string' ||
      !uuid.test(id) ||
      typeof request !== 'string' ||
      !uuid.test(request) ||
      typeof text !== 'string' ||
      unhandledCodexCommand(text) ||
      !Array.isArray(images) ||
      images.length > AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT ||
      images.some(
        (url) =>
          typeof url !== 'string' ||
          !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(url)
      ) ||
      images.reduce((n, url) => n + url.length, 0) > CLIPBOARD_IMAGE_MAX_BASE64_CHARS ||
      text.includes('\0') ||
      Buffer.byteLength(text) > MAX_TEXT_BYTES ||
      (action !== undefined &&
        (!action ||
          !['queue', 'start', 'steer', 'interrupt', 'promote', 'continue'].includes(action.mode) ||
          (action.mode === 'promote' &&
            (typeof action.messageId !== 'string' ||
              !uuid.test(action.messageId) ||
              typeof action.revision !== 'string' ||
              !/^[a-f0-9]{64}$/.test(action.revision))) ||
          (action.mode !== 'queue' &&
            (typeof action.turnId !== 'string' || !uuid.test(action.turnId))))) ||
      (action?.mode === 'interrupt' || action?.mode === 'promote' || action?.mode === 'continue'
        ? text !== '' || images.length > 0
        : !text.trim() && !images.length)
    ) {
      return 'invalid'
    }
    // Two devices can click the same card with different request IDs.
    const promotion = action?.mode === 'promote' ? action : undefined
    const file = join(
      receipts,
      promotion
        ? `promote-${id.toLowerCase()}-${promotion.messageId.toLowerCase()}`
        : action?.mode === 'continue'
          ? `continue-${id.toLowerCase()}-${action.turnId.toLowerCase()}`
          : request.toLowerCase()
    )
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          id,
          text,
          action?.mode,
          action && action.mode !== 'queue' ? action.turnId : null,
          ...(promotion ? [promotion.revision] : []),
          ...images
        ])
      )
      .digest('hex')
    async function saved(): Promise<LocalCodexSendResult | null> {
      const record = await readFile(file, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') {
          return null
        }
        throw error
      })
      if (record === null) {
        return null
      }
      for (const state of ['started', 'steered', 'queued', 'stopping'] as const) {
        if (record === `${digest}\n${state}`) {
          return state
        }
      }
      return 'unknown'
    }
    const prior = await saved().catch(() => 'unknown' as const)
    if (prior) {
      return prior
    }
    let peer: DesktopPeer
    try {
      peer = await connect()
    } catch {
      return 'offline'
    }
    let attempted = false
    try {
      const target = await decide(home, id, action, peer.call, binding?.cwd)
      if (binding && 'startOnly' in binding && target.method !== 'turn/start') {
        return 'unavailable'
      }
      await mkdir(receipts, { recursive: true, mode: 0o700 })
      try {
        await writeFile(file, digest, { flag: 'wx', mode: 0o600, flush: true })
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
          return (await saved()) ?? 'unknown'
        }
        throw error
      }
      const observer = binding && 'check' in binding ? binding : undefined
      observer?.check()
      attempted = true
      if (target.method === 'continueInterrupted') {
        const reply = await peer.call('continueInterrupted', {
          threadId: id,
          turnId: target.turnId
        })
        if (reply.status === 'unavailable') {
          await unlink(file)
          return 'unavailable'
        }
        if (reply.status !== 'started') {
          return 'unknown'
        }
        await appendFile(file, '\nstarted')
        return 'started'
      }
      if (promotion) {
        if (target.method !== 'turn/steer' || target.turnId !== promotion.turnId) {
          throw unavailable()
        }
        const reply = await peer.call('promote', {
          threadId: id,
          turnId: promotion.turnId,
          messageId: promotion.messageId,
          revision: promotion.revision
        })
        if (reply.status === 'stale') {
          await unlink(file)
          return 'unavailable'
        }
        if (reply.status !== 'steered') {
          return 'unknown'
        }
        await appendFile(file, '\nsteered')
        return 'steered'
      }
      const result = await dispatch(peer.call, target, id, request, text, images, observer?.onTurn)
      if (result !== 'unknown') {
        await appendFile(file, `\n${result}`)
      }
      return result
    } catch {
      return attempted ? 'unknown' : 'unavailable'
    } finally {
      peer.close()
    }
  }
}

export async function sendLocalCodex(
  id: string,
  request: string,
  text: string,
  action?: LocalCodexAction,
  images: string[] = []
): Promise<LocalCodexSendResult> {
  try {
    const config = settings()
    return await createDesktopSender(config.home, config.receipts, config.connect)(
      id,
      request,
      text,
      action,
      images
    )
  } catch {
    return 'offline'
  }
}
