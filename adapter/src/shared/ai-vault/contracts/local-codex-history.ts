import type { CodexStream, Details } from './local-codex-details'
import { recentCodexThreads, type RecentRange } from '../local-codex-recent'
import type { AgentJournalThreadGoal } from '../../agent-session/journal/agent-session-journal-types'
import type { OriginalChunk } from '../local-codex-images'
import type { Manage } from './local-codex-actions'
import type {
  LocalCodexModels,
  ModelChange,
  ModelSelection,
  NextTurnSettings
} from './local-codex-model'
import type { Interaction, QuestionApi } from './local-codex-questions'
import type {
  NativeChatMessage,
  NativeChatTurnLifecycle
} from '../../native-chat/native-chat-types'
import type { AgentListStatus } from '../../agent-status/presentation/agent-list-status'
export type LocalCodexNoticeKind = 'waiting' | 'permission' | 'done' | 'failed'
export type LocalCodexNotice = {
  id: string
  title?: string
  kind: LocalCodexNoticeKind
  action: 'announce' | 'open' | 'sound' | 'unread'
}
export type LocalCodexActivity = {
  question?: { id: string; at: number; continued?: boolean }
  compacting?: boolean
  compacted?: boolean
  state: AgentListStatus
  at?: number
  lifecycle?: NativeChatTurnLifecycle
}
export function visibleCodexState(activity?: LocalCodexActivity) {
  return activity?.question && !activity.question.continued && activity.state !== 'permission'
    ? 'waiting'
    : (activity?.state ?? 'unconfirmed')
}
export type LocalCodexDraftTarget = LocalCodexProject | 'chats'
export type LocalCodexThread = {
  sideParent?: string
  workspace?: { path: string; repo?: string; label: string; missing?: boolean }
  draftTarget?: LocalCodexDraftTarget
  id: string
  project: string
  title: string
  archived: boolean
  updated: number
  activity?: LocalCodexActivity
  group?: string
  pinned?: boolean
  order?: number
  access?: 'restricted' | 'unavailable'
}
export type LocalCodexProject = {
  id: string
  name: string
  root: string
  revision?: string
  merged?: boolean
}
export type LocalCodexList = {
  recentRange?: RecentRange
  workspaceView?: boolean
  threads: LocalCodexThread[]
  projects: LocalCodexProject[]
  desktop: boolean
  skipped: number
}
export type LocalCodexCursor = { revision: string; before: number }
export const LOCAL_CODEX_MOBILE_READ = 'aiVault.localCodex.read.v1'
export const LOCAL_CODEX_MOBILE_SEND = 'aiVault.localCodex.send.v2'

export function groupLocalCodexThreads(
  list: LocalCodexList,
  rows: LocalCodexThread[],
  grouped = true,
  recentFrom?: LocalCodexList
) {
  const groups = new Map<string, LocalCodexThread[]>()
  if (grouped) {
    groups.set('pinned', [])
    if (recentFrom) {
      groups.set('recent', [])
    }
    for (const project of list.projects) {
      groups.set(project.id, [])
    }
    groups.set('chats', [])
    groups.set('other', [])
  }
  for (const row of rows) {
    const key = grouped
      ? row.pinned && !row.archived
        ? 'pinned'
        : (row.group ?? 'other')
      : 'recent'
    if (!groups.has(key)) {
      groups.set(key, [])
    }
    groups.get(key)?.push(row)
  }
  if (grouped) {
    for (const items of groups.values()) {
      items.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
    }
    if (!groups.get('pinned')?.length) {
      groups.delete('pinned')
    }
    if (recentFrom) {
      groups.set('recent', recentCodexThreads(recentFrom.threads, recentFrom.recentRange))
    }
  }
  return groups
}
export type LocalCodexDelivery = 'received' | 'completed' | 'interrupted' | 'failed'
export type LocalCodexAction =
  | { mode: 'queue' }
  | { mode: 'promote'; turnId: string; messageId: string; revision: string }
  | { mode: 'start' | 'steer' | 'interrupt' | 'continue'; turnId: string }
export type LocalCodexSendResult =
  | 'queued'
  | 'started'
  | 'steered'
  | 'stopping'
  | 'unknown'
  | 'offline'
  | 'unavailable'
  | 'invalid'
export type CodexOutlineEntry = {
  id: string
  text: string
  hasImages: boolean
  slotIndex: null
  timestamp: null
}
export type CodexHistoryWindow = {
  scope: string
  entries: CodexOutlineEntry[]
  before: number | null
}
export type LocalCodexPage = {
  pendingInput?: { id: string; text: string; at: number }
  streams?: CodexStream[]
  itemIds?: string[]
  idleQueue?: Interaction['queue']
  title?: string
  latestTurnId?: string
  canContinue?: boolean
  hasQuestions?: boolean
  presentation?: {
    contextReminder?: { turn: string; ceiling: number }
    contextTurnWindow?: { turn: string; left: number[] }
    details?: Details
    modelStatus?: 'restricted' | 'empty' | 'unavailable'
    models?: LocalCodexModels
    settings?: NextTurnSettings
    canRewind?: boolean
    goal?: AgentJournalThreadGoal | null
    model?: string
    effort?: string
    tokens?: { used: number; limit: number }
  }
  deliveries: Record<string, LocalCodexDelivery>
  appendedFrom?: string
  revision: string
  activity: LocalCodexActivity
  messages: NativeChatMessage[]
  older: LocalCodexCursor | null
  partial: boolean
}
export type LocalCodexChange =
  | { kind: 'recentRange'; range: RecentRange }
  | { kind: 'workspaceView'; enabled: boolean }
  | { kind: 'archive'; id: string; archived: boolean }
  | { kind: 'project' | 'thread'; id: string; target: string; after: boolean }
export type LocalCodexHistoryApi = {
  collaboration?(id: string, enabled?: boolean): Promise<string | null>
  coordinatorWake?(id: string, session: string, enabled?: boolean): Promise<boolean>
  image?(id: string, key: string, offset: number): Promise<OriginalChunk>
  historyWindow?(id: string, before?: number): Promise<CodexHistoryWindow>
  onNotice?(listener: (notice: LocalCodexNotice) => void): () => void
  viewing?(id: string | null): void
  manage?: Manage
  setModel?(change: ModelChange): Promise<ModelSelection | null>
  organize?(change: LocalCodexChange): Promise<void>
  questions?: QuestionApi
  suggestion?(id: string, turnId: string): Promise<string | null>
  send?(
    id: string,
    request: string,
    text: string,
    action?: LocalCodexAction,
    images?: string[]
  ): Promise<LocalCodexSendResult>
  sync(
    id: string,
    revision: string
  ): Promise<{ activity: LocalCodexActivity; page?: LocalCodexPage }>
  openDesktop?(id: string): Promise<void>
  list(): Promise<LocalCodexList>
  read(id: string, cursor?: LocalCodexCursor): Promise<LocalCodexPage>
}
