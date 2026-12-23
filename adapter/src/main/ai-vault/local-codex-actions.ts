import { projectFiles, projectDownload } from './local-codex-project-files'
import type { Call } from './local-codex-connection'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { unavailable } from './local-codex-files'
import { isAbsolute } from 'node:path'
import { unhandledCodexCommand } from '../../shared/ai-vault/local-codex-commands'
import { codexThreadGoalState } from '../codex/structured/journal/codex-goal-journal-rows'
import { manageProject } from './local-codex-projects'
import { forkDesktopChat } from './local-codex-side-chat'
import { readDesktopSuggestion } from './local-codex-suggestion'
import {
  desktopAction,
  desktopResult,
  type DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'
import { directory, uuid, settings, verify, desktopSide } from './local-codex-verified'
import { configureCompact, observeCodexInput } from './local-codex-auto'
import { compact } from './local-codex-compaction'
import { desktopCatalog, liveProjectLayout } from './local-codex-catalog'
import { liveFileProject } from './local-codex-project-scope'
const changing = new Set<string>()
async function projectAt(home: string, id: string, cwd: string, call: Call) {
  const owner = desktopSide(home, id)?.parent ?? id
  return liveFileProject(await desktopCatalog(home), owner, cwd, call)
}

export async function readCodexDownload(
  id: string,
  path: string,
  range?: { offset: number; length: number }
) {
  if (
    !uuid.test(id) ||
    !path ||
    path.length > 2048 ||
    isAbsolute(path) ||
    path.includes('\\') ||
    path.split('/').some((part) => !part || part.startsWith('.') || part.includes(':'))
  ) {
    throw unavailable()
  }
  const cfg = settings()
  const peer = await cfg.connect()
  try {
    const check = async () => {
      const { thread } = await verify(cfg.home, id, peer.call)
      const cwd = directory(thread?.cwd)
      const group = cwd && (await projectAt(cfg.home, id, cwd, peer.call))
      if (!cwd || !group) {
        throw unavailable()
      }
      return { cwd, ...group }
    }
    const before = await check()
    const file = await projectDownload(before.root, path, range)
    const after = await check()
    if (before.cwd !== after.cwd || before.id !== after.id || before.root !== after.root) {
      throw unavailable()
    }
    return file
  } finally {
    peer.close()
  }
}
export async function manageLocalCodex(
  input: unknown,
  options?: {
    includeDownloads?: boolean
    store?: RuntimeStore
    deviceId?: string
    skydive?: 'desktop' | 'mobile'
  }
): Promise<DesktopResult> {
  const parsed = desktopAction.safeParse(input)
  if (!parsed.success) {
    return { status: 'unavailable' }
  }
  const action = parsed.data
  if (action.kind === 'skydive') {
    if (!options?.skydive || (action.command.op === 'disable' && options.skydive !== 'desktop')) {
      return { status: 'unavailable' }
    }
    return (await import('./local-skydive')).controlSkydive(action.command)
  }
  if (action.kind === 'autoPresence') {
    observeCodexInput(action.id, options?.deviceId ?? 'desktop', action.draft, action.turn)
    return { status: 'ok' }
  }
  if ((action.kind === 'edit' || action.kind === 'rewind') && unhandledCodexCommand(action.text)) {
    return { status: 'unavailable' }
  }
  if (
    action.kind === 'addProject' ||
    action.kind === 'chatModels' ||
    action.kind === 'createProjectlessChat' ||
    action.kind === 'createChat' ||
    action.kind === 'projectModels'
  ) {
    return manageProject(action)
  }
  if (
    action.kind === 'recentRange' ||
    action.kind === 'workspaceView' ||
    action.kind === 'archive' ||
    action.kind === 'project' ||
    action.kind === 'thread'
  ) {
    try {
      const { localCodexHistory } = await import('./local-codex-reader')
      await localCodexHistory().organize(action)
      return { status: 'ok' }
    } catch {
      return { status: 'unavailable' }
    }
  }
  if (action.kind === 'suggestion') {
    const text = await readDesktopSuggestion(action.id, action.turnId).catch(() => null)
    return text ? { status: 'ok', text } : { status: 'unavailable' }
  }
  if (action.kind === 'watch') {
    const cfg = settings()
    try {
      const side = desktopSide(cfg.home, action.id)
      const row = (await desktopCatalog(cfg.home))?.rows.find(
        (row) => row.id === (side?.parent ?? action.id)
      )
      if (!row) {
        return { status: 'unavailable' }
      }
      const peer = await cfg.connect()
      try {
        const update = desktopResult.parse(
          await peer.call('watch', { threadId: action.id, version: action.version })
        )
        if (update.streams?.length) {
          const { thread } = await verify(cfg.home, action.id, peer.call)
          if (directory(thread?.cwd) !== directory(row.project)) {
            return { status: 'unavailable' }
          }
        }
        return update
      } finally {
        peer.close()
      }
    } catch {
      return { status: 'unavailable' }
    }
  }
  const reading = action.kind === 'files' || action.kind === 'preview' || action.kind === 'worker'
  const key = action.id + ('messageId' in action ? action.messageId : action.kind)
  if (!reading && changing.has(key)) {
    return { status: 'stale' }
  }
  if (!reading) {
    changing.add(key)
  }
  let attempted = false
  try {
    const cfg = settings(),
      peer = await cfg.connect()
    try {
      if (action.kind === 'removeProject') {
        const live = liveProjectLayout(new Map(), await peer.call('projects', {}))
        const target = live?.projects.find((p) => p.id === action.id)
        if (!target || target.merged || target.revision !== action.revision) {
          return { status: 'stale' }
        }
        attempted = true
        return desktopResult.parse(
          await peer.call('removeProject', { id: action.id, revision: action.revision })
        )
      }
      const { thread, status } = await verify(cfg.home, action.id, peer.call)
      if (action.kind === 'autoCompact') {
        return await configureCompact(action)
      }
      if (action.kind === 'pin') {
        const side = desktopSide(cfg.home, action.id)
        if (side ? !side.persistent : thread?.attachedToThreadId || thread?.ephemeral) {
          return { status: 'unavailable' }
        }
        attempted = true
        return desktopResult.parse(
          await peer.call('pin', {
            threadId: action.id,
            pinned: action.pinned,
            parent: side?.parent,
            title: side ? thread?.name || 'Side chat' : undefined
          })
        )
      }
      if (action.kind === 'rewind') {
        if (status.type === 'active') {
          return { status: 'busy' }
        }
        if (!thread?.cwd) {
          return { status: 'unavailable' }
        }
        attempted = true
        return desktopResult.parse(
          await peer.call('rewind', { ...action, threadId: action.id, cwd: thread.cwd })
        )
      }
      if (
        action.kind === 'files' ||
        action.kind === 'preview' ||
        action.kind === 'fork' ||
        action.kind === 'forkOptions' ||
        action.kind === 'sideChat' ||
        action.kind === 'sideChats' ||
        action.kind === 'worker'
      ) {
        if (!thread || typeof thread.cwd !== 'string') {
          return { status: 'unavailable' }
        }
        const cwd = directory(thread.cwd)
        if (!cwd) {
          return { status: 'unavailable' }
        }
        if (
          action.kind === 'fork' ||
          action.kind === 'forkOptions' ||
          action.kind === 'sideChat' ||
          action.kind === 'sideChats'
        ) {
          return await forkDesktopChat(cfg, peer.call, action, thread.cwd)
        }
        const project = () => projectAt(cfg.home, action.id, cwd, peer.call)
        const group = await project()
        if (!group || (action.kind === 'worker' && directory(group.root) !== cwd)) {
          return { status: 'unavailable' }
        }
        const result =
          action.kind === 'worker'
            ? desktopResult.parse(
                await peer.call('worker', {
                  threadId: action.id,
                  childId: action.childId,
                  cwd: thread.cwd
                })
              )
            : await projectFiles(
                group.root,
                action,
                peer.call,
                options?.includeDownloads,
                options?.store
              )
        const fresh = await verify(cfg.home, action.id, peer.call)
        const after = await project()
        return directory(fresh.thread?.cwd) === cwd &&
          after?.id === group.id &&
          after.root === group.root
          ? result
          : { status: 'unavailable' }
      }
      if (action.kind === 'rename') {
        const title =
          thread?.name ||
          (await desktopCatalog(cfg.home))?.rows.find((r) => r.id === action.id)?.title
        if (title !== action.previous) {
          return { status: 'stale' }
        }
      }
      attempted = true
      if (action.kind === 'goal') {
        const result = await peer.call('goal', { ...action, threadId: action.id })
        if (result.status !== 'ok') {
          return desktopResult.parse({ status: result.status })
        }
        const state = codexThreadGoalState('thread/goal/updated', result)
        if (result.goal !== null && state?.state !== 'set') {
          return { status: 'unknown' }
        }
        return desktopResult.parse({
          status: 'ok',
          goal: state?.state === 'set' ? state.goal : null
        })
      }
      if (action.kind === 'compact') {
        return await compact(action.id, action.turnId, peer.call)
      }
      return desktopResult.parse(await peer.call(action.kind, { ...action, threadId: action.id }))
    } finally {
      peer.close()
    }
  } catch {
    return { status: attempted ? 'unknown' : 'unavailable' }
  } finally {
    if (!reading) {
      changing.delete(key)
    }
  }
}
