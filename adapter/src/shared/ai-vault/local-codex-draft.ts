import type {
  LocalCodexPage,
  LocalCodexDraftTarget,
  LocalCodexThread,
  LocalCodexSendResult
} from './contracts/local-codex-history'
import type { Manage } from './contracts/local-codex-actions'
import { resolveModelChange, type ModelChange } from './contracts/local-codex-model'
export function chatDraft(target: LocalCodexDraftTarget, zh: boolean): LocalCodexThread {
  const group = target === 'chats' ? target : target.id
  const project = target === 'chats' ? '' : target.name
  return {
    id: `draft:${group}`,
    group,
    project,
    title: project ? `${zh ? '新会话' : 'New chat'} · ${project}` : zh ? '新聊天' : 'New chat',
    archived: false,
    updated: 0,
    draftTarget: target
  }
}
export function emptyDraft(): LocalCodexPage {
  return {
    revision: 'draft',
    messages: [],
    deliveries: {},
    older: null,
    partial: false,
    activity: { state: 'idle' }
  }
}
export async function draftModels(project: LocalCodexDraftTarget, manage: Manage) {
  if (project === 'chats') {
    return (await manage({ kind: 'chatModels' })).models ?? []
  }
  if (!project.revision) {
    return []
  }
  const result = await manage({ kind: 'projectModels', id: project.id, revision: project.revision })
  return result.models ?? []
}
export function draftSelection(page: LocalCodexPage | undefined, change: ModelChange) {
  return resolveModelChange(page?.presentation?.models ?? [], change)
}
export type StartChat = (
  request: string,
  text: string,
  images: string[]
) => Promise<LocalCodexSendResult>
export async function startDraftChat(
  project: LocalCodexDraftTarget,
  manage: Manage,
  facts: LocalCodexPage['presentation'],
  open: (row: LocalCodexThread) => void,
  request: string,
  text: string,
  images: string[]
): Promise<LocalCodexSendResult> {
  const target =
    project === 'chats'
      ? { kind: 'createProjectlessChat' as const }
      : project.revision
        ? { kind: 'createChat' as const, id: project.id, revision: project.revision }
        : null
  if (!target) {
    return 'unavailable'
  }
  const result = await manage({
    ...target,
    request,
    text,
    images,
    selection: facts?.model ? { model: facts.model, effort: facts.effort ?? null } : null
  })
  const id = result.threadId
  if (result.status !== 'ok' || !id) {
    return result.status === 'unknown' ? 'unknown' : 'unavailable'
  }
  setTimeout(
    () =>
      open({
        id,
        group: project === 'chats' ? project : project.id,
        project: project === 'chats' ? '' : project.name,
        title: project === 'chats' ? 'Codex' : project.name,
        archived: false,
        updated: Date.now()
      }),
    0
  )
  return 'started'
}
