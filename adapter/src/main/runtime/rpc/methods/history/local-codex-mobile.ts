import type { z } from 'zod'
import type {
  FileReadChunk,
  FileTreePath
} from '../../../../../shared/rpc-contract/filesystem/files-params'
import type { LocalCodexReadParams } from '../../../../../shared/rpc-contract/ai-vault/ai-vault-params'
import { isNotificationSourceEnabled } from '../../../../../shared/notifications/notification-source-gate'
import type {
  DesktopAction,
  DesktopResult
} from '../../../../../shared/ai-vault/contracts/local-codex-actions'
import type { RpcContext } from '../../core'
import { codexActiveId } from '../../../../../shared/ai-vault/local-codex-active'
import { mobileCodexReadEnabled } from '../../../../ai-vault/local-codex-mobile-access'

type Caller = Pick<
  RpcContext,
  'callerScope' | 'caller' | 'clientKind' | 'pairedDeviceId' | 'pairedDeviceParentId' | 'plugin'
>

export function canReadMobileCodex(context: Caller) {
  const { callerScope, caller, pairedDeviceId } = context
  return (
    mobileCodexReadEnabled() &&
    context.clientKind === 'mobile' &&
    callerScope?.kind === 'mobile' &&
    !callerScope.delegated &&
    !context.pairedDeviceParentId &&
    !context.plugin &&
    !!pairedDeviceId &&
    caller?.kind === 'paired-device' &&
    caller.deviceId === pairedDeviceId &&
    !caller.agent
  )
}

// The installed shell downloads the original through files.stat and files.readChunk.
export function codexDownload(
  params: z.infer<typeof FileReadChunk> | z.infer<typeof FileTreePath>,
  context: Caller
) {
  const id = params.worktree.startsWith('id:') ? codexActiveId(params.worktree.slice(3)) : undefined
  if (!id) {
    return null
  }
  if (!canReadMobileCodex(context)) {
    throw new Error('path_not_found')
  }
  return import('../../../../ai-vault/local-codex-actions').then((m) =>
    m.readCodexDownload(id, params.relativePath, 'offset' in params ? params : undefined)
  )
}

export async function mobileCodexReader(context: Caller) {
  if (!canReadMobileCodex(context)) {
    throw Object.assign(new Error('Local Codex history unavailable'), { code: 'forbidden' })
  }
  return (await import('../../../../ai-vault/local-codex-reader')).localCodexHistory()
}
export async function manageMobileCodex(
  action: DesktopAction,
  context: RpcContext
): Promise<DesktopResult> {
  if (process.env.ORCA_LOCAL_CODEX_MOBILE_SEND !== '1') {
    return { status: 'unavailable' }
  }
  await mobileCodexReader(context)
  if (action.kind === 'createChat' || action.kind === 'createProjectlessChat') {
    const { mobileCodexImages } = await import('./local-codex-images')
    const images = await mobileCodexImages(context.clientId, action.images).catch(() => null)
    if (!images) {
      return { status: 'unavailable' }
    }
    action = { ...action, images }
  }
  return (await import('../../../../ai-vault/local-codex-actions')).manageLocalCodex(action, {
    store: action.kind === 'files' && action.query ? context.runtime.requireStore() : undefined,
    deviceId: context.pairedDeviceId ?? undefined,
    skydive: 'mobile',
    includeDownloads: true
  })
}
export async function modelMobileCodex(change: unknown, context: RpcContext) {
  if (process.env.ORCA_LOCAL_CODEX_MOBILE_SEND !== '1') {
    return { selection: null }
  }
  await mobileCodexReader(context)
  const { setLocalCodexModel } = await import('../../../../ai-vault/local-codex-model')
  return { selection: await setLocalCodexModel(change) }
}
export async function mobileCodexList(context: RpcContext) {
  const reader = await mobileCodexReader(context)
  const prefs = context.runtime.requireStore().getSettings().notifications
  if (!prefs) {
    return reader.list()
  }
  return {
    ...(await reader.list()),
    noticePolicy: {
      done: isNotificationSourceEnabled(prefs, 'agent-task-complete', 'done'),
      waiting: isNotificationSourceEnabled(prefs, 'agent-task-complete', 'waiting'),
      suppressWhenFocused: prefs.suppressWhenFocused
    }
  }
}
export async function readMobileCodex(
  { id, cursor, revision, outlineBefore, image }: z.infer<typeof LocalCodexReadParams>,
  context: RpcContext
) {
  const history = await mobileCodexReader(context)
  if (image) {
    return history.image(id, image.key, image.offset)
  }
  if (outlineBefore !== undefined) {
    return history.historyWindow(id, outlineBefore)
  }
  if (!cursor && revision) {
    return history.sync(id, revision)
  }
  const page = await history.read(id, cursor)
  return { activity: page.activity, page }
}
