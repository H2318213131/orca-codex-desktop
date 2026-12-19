import { randomUUID } from 'node:crypto'
import { asRecord } from './parsing/session-record-fields'
import {
  desktopResult,
  type DesktopAction,
  type DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'
import { MAX_TEXT_BYTES, unhandledCodexCommand } from '../../shared/ai-vault/local-codex-commands'
import { desktopCatalog } from './local-codex-catalog'
import { inspectCodexWorktree } from './local-codex-worktree'
import type { Call } from './local-codex-connection'
import { createDesktopSender } from './local-codex-send'
import {
  directory,
  type settings,
  uuid,
  verify,
  rememberDesktopSide,
  desktopSide
} from './local-codex-verified'

export async function forkDesktopChat(
  cfg: ReturnType<typeof settings>,
  call: Call,
  action: Extract<DesktopAction, { kind: 'fork' | 'forkOptions' | 'sideChat' | 'sideChats' }>,
  cwd: string
): Promise<DesktopResult> {
  const { id } = action
  const catalog = await desktopCatalog(cfg.home)
  const source = catalog?.rows.find((row) => row.id === id)
  if (!catalog || !source || directory(source.project) !== directory(cwd)) {
    return { status: 'unavailable' }
  }
  const layout = catalog.withProjects(await call('projects', {}))
  const group = layout?.place(source, source.native).group
  if (!layout || !group || group === 'other') {
    return { status: 'unavailable' }
  }
  const projectless = group === 'chats'
  const path = directory(cwd)
  if (!path) {
    return { status: 'unavailable' }
  }
  if (action.kind === 'sideChats') {
    const list = await call('thread/list', {
      currentAccountOnly: true,
      attachedToThreadId: id,
      modelProviders: [],
      archived: false,
      limit: 50
    })
    const pins = new Set(layout.pinnedSides.filter((t) => t.parent === id).map((t) => t.id))
    const sideChats: { id: string; title: string; pinned: boolean }[] = []
    for (const item of Array.isArray(list.data) ? list.data : []) {
      const row = asRecord(item)
      if (
        !row ||
        typeof row.id !== 'string' ||
        row.id === id ||
        row.ephemeral ||
        row.parentThreadId ||
        row.attachedToThreadId !== id ||
        (row.forkedFromId != null && row.forkedFromId !== id) ||
        directory(row.cwd) !== path ||
        row.archived ||
        asRecord(row.source)?.subAgent
      ) {
        continue
      }
      rememberDesktopSide(row.id, {
        home: cfg.home,
        parent: id,
        cwd: path,
        persistent: true,
        tracked: true
      })
      sideChats.push({
        id: row.id,
        pinned: pins.has(row.id),
        title: typeof row.name === 'string' ? row.name : ''
      })
    }
    return { status: 'ok', sideChats }
  }
  const project = layout.projects.find((p) => p.id === group)
  const workspace =
    project && (action.kind === 'forkOptions' || (action.kind === 'fork' && action.newWorktree))
      ? await inspectCodexWorktree(cwd).catch(() => undefined)
      : undefined
  const canCreateWorktree =
    !!workspace?.repo &&
    !!project &&
    directory(workspace.path) === path &&
    [workspace.path, workspace.repo].some((path) => directory(path) === directory(project.root))
  if (action.kind === 'forkOptions') {
    return { status: 'ok', canCreateWorktree }
  }
  const side = action.kind === 'sideChat'
  if (
    side
      ? action.question.includes('\0') ||
        unhandledCodexCommand(action.question) ||
        Buffer.byteLength(action.question) > MAX_TEXT_BYTES
      : action.newWorktree && !canCreateWorktree
  ) {
    return { status: 'unavailable' }
  }
  try {
    const result = desktopResult.parse(
      await call(action.kind, {
        threadId: id,
        cwd,
        projectless,
        ...(side
          ? {}
          : { turnId: action.turnId, latest: action.latest, newWorktree: action.newWorktree })
      })
    )
    if (result.status !== 'ok') {
      return { status: result.status }
    }
    const child = result.threadId
    if (
      !child ||
      !uuid.test(child) ||
      child === id ||
      catalog.rows.some((r) => r.id === child) ||
      (desktopSide(cfg.home, child) && (!side || desktopSide(cfg.home, child)?.parent !== id))
    ) {
      return { status: 'unknown' }
    }
    if (!side) {
      return { status: 'ok', threadId: child }
    }
    if (result.persistent === undefined) {
      return { status: 'unknown' }
    }
    rememberDesktopSide(child, {
      home: cfg.home,
      parent: id,
      cwd: path,
      tracked: true,
      persistent: result.persistent
    })
    const fresh = await verify(cfg.home, child, call)
    if (fresh.status.type !== 'idle') {
      return { status: 'unknown' }
    }
    if (!action.question) {
      return result
    }
    const turns = await call('thread/turns/list', {
      threadId: child,
      sortDirection: 'desc',
      itemsView: 'summary',
      limit: 1
    })
    if (!Array.isArray(turns.data) || turns.data.length) {
      return { status: 'unknown' }
    }
    // Never steer or queue the initial question if the child changed during creation.
    const send = createDesktopSender(cfg.home, cfg.receipts, cfg.connect, {
      cwd: path,
      startOnly: true
    })
    const sent = await send(child, randomUUID(), action.question)
    return {
      ...result,
      sideDelivery: sent === 'started' ? 'sent' : sent === 'unknown' ? 'unconfirmed' : 'failed'
    }
  } catch {
    return { status: 'unknown' }
  }
}
