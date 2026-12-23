import { compactRule, compactPreferences } from '../local-codex-auto'
import { detailActions, detailResult } from './local-codex-details'
import { recentRanges } from '../local-codex-recent'
import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { localCodexModels, modelSelection } from './local-codex-model'
const id = lazyZodSchema(() => z.uuid())
export const desktopAction = lazyZodSchema(() => {
  const row = {
    id,
    messageId: z.string().min(1).max(256),
    revision: z.string().regex(/^[a-f0-9]{64}$/)
  }
  const firstTurn = {
    request: id,
    text: z.string().max(131072),
    images: z.array(z.string()).max(32),
    selection: modelSelection.nullable()
  }
  return z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('skydive'),
      command: z.discriminatedUnion('op', [
        z.strictObject({ op: z.literal('status') }),
        z.strictObject({
          op: z.enum(['open', 'stop', 'continue', 'mute', 'disable']),
          request: id
        }),
        z.strictObject({
          op: z.literal('send'),
          request: id,
          text: z.string().trim().min(1).max(4000)
        })
      ])
    }),
    ...detailActions(),
    z.strictObject({
      kind: z.literal('autoPresence'),
      id,
      draft: z.boolean(),
      turn: z.uuid().optional()
    }),
    z.strictObject({
      kind: z.literal('autoCompact'),
      id,
      change: z
        .discriminatedUnion('scope', [
          z.strictObject({ scope: z.literal('global'), rule: compactRule }),
          z.strictObject({ scope: z.literal('chat'), rule: compactRule.nullable() })
        ])
        .optional()
    }),
    z.strictObject({ kind: z.literal('recentRange'), range: z.enum(recentRanges) }),
    z.strictObject({ kind: z.literal('workspaceView'), enabled: z.boolean() }),
    z.strictObject({
      kind: z.literal('rewind'),
      id,
      turnId: id,
      latestTurnId: id,
      itemId: z.string().min(1).max(256),
      previous: z.string().max(131072),
      text: z
        .string()
        .max(131072)
        .refine((s) => !!s.trim() && !s.includes('\0'))
    }),
    z.strictObject({
      kind: z.literal('project'),
      id: z.string().min(1).max(1024),
      target: z.string().min(1).max(1024),
      after: z.boolean()
    }),
    z.strictObject({ kind: z.literal('thread'), id, target: id, after: z.boolean() }),
    z.strictObject({ kind: z.literal('archive'), id, archived: z.boolean() }),
    z.strictObject({ kind: z.literal('pin'), id, pinned: z.boolean() }),
    z.strictObject({
      kind: z.literal('addProject'),
      root: z
        .string()
        .min(1)
        .max(32767)
        .refine((v) => !v.includes('\0')),
      name: z
        .string()
        .trim()
        .min(1)
        .max(128)
        .refine((v) => !/[\r\n\0]/.test(v))
    }),
    z.strictObject({
      kind: z.literal('projectModels'),
      id: z.string().min(1).max(1024),
      revision: row.revision
    }),
    z.strictObject({ kind: z.literal('chatModels') }),
    z.strictObject({ kind: z.literal('createProjectlessChat'), ...firstTurn }),
    z.strictObject({
      kind: z.literal('createChat'),
      id: z.string().min(1).max(1024),
      revision: row.revision,
      ...firstTurn
    }),
    z.strictObject({ kind: z.literal('suggestion'), id, turnId: id }),
    z.strictObject({
      kind: z.literal('removeProject'),
      id: z.string().min(1).max(1024),
      revision: row.revision
    }),
    z.strictObject({ kind: z.literal('compact'), id, turnId: id }),
    z.strictObject({
      kind: z.literal('rename'),
      id,
      title: z
        .string()
        .trim()
        .min(1)
        .max(60)
        .refine((s) => !/[\r\n]/.test(s)),
      previous: z.string().max(4096)
    }),
    z.strictObject({ kind: z.literal('edit'), ...row, text: z.string().max(128 * 1024) }),
    z.strictObject({ kind: z.literal('delete'), ...row }),
    z.strictObject({ kind: z.literal('draft'), ...row })
  ])
})
export const desktopResult = lazyZodSchema(() =>
  z.object({
    ...detailResult(),
    preferences: compactPreferences.optional(),
    status: z.enum(['ok', 'busy', 'stale', 'unavailable', 'unknown']),
    projectId: z.string().optional(),
    existing: z.boolean().optional(),
    alreadyCompacted: z.boolean().optional(),
    threadId: id.optional(),
    models: localCodexModels.optional(),
    text: z.string().optional()
  })
)
export type DesktopAction = z.infer<typeof desktopAction>
export type DesktopResult = z.infer<typeof desktopResult>
export type Manage = (action: DesktopAction) => Promise<DesktopResult>
export function pinLabel(pinned: boolean | undefined, zh: boolean) {
  return pinned ? (zh ? '取消置顶' : 'Unpin') : zh ? '置顶' : 'Pin'
}
export async function changePin(
  manage: Manage,
  row: { id: string; pinned?: boolean },
  zh: boolean
) {
  const result = await manage({ kind: 'pin', id: row.id, pinned: !row.pinned }).catch(() => ({
    status: 'unknown' as const
  }))
  return result.status === 'ok' ? '' : actionError(result.status, zh)
}
export function isCompact(text: string) {
  return /^\/compact(?:\s|$)/i.test(text.trim())
}
export function actionError(status: DesktopResult['status'], zh: boolean) {
  switch (status) {
    case 'busy':
      return zh ? '会话仍在运行或有待处理的请求。' : 'This chat is busy or has pending requests.'
    case 'stale':
      return zh ? '内容已变化，请刷新后重试。' : 'This changed. Refresh and try again.'
    case 'unknown':
      return zh
        ? '结果尚未确认，请先在 Codex 中核对。'
        : 'Check Codex before retrying. The result is uncertain.'
    default:
      return zh
        ? '操作不可用，请检查官方 Codex 是否已打开及会话权限。'
        : 'Check Desktop and access to this chat.'
  }
}
export type Editor = Extract<DesktopAction, { kind: 'rename' | 'edit' | 'delete' | 'rewind' }>
export type QueueTarget = { messageId: string; revision?: string; text: string }
export async function openQueueEditor(
  manage: Manage,
  id: string,
  row: QueueTarget,
  remove: boolean,
  zh: boolean
): Promise<Editor> {
  if (!row.revision) {
    throw new Error(actionError('stale', zh))
  }
  const target = { id, messageId: row.messageId, revision: row.revision }
  if (remove) {
    return { kind: 'delete', ...target }
  }
  const result = await manage({ kind: 'draft', ...target }).catch(() => ({
    status: 'unknown' as const,
    text: undefined
  }))
  if (result.status !== 'ok' || result.text === undefined) {
    throw new Error(actionError(result.status, zh))
  }
  return { kind: 'edit', ...target, text: result.text }
}
export function editorLabel(kind: Editor['kind'], zh: boolean) {
  if (kind === 'rewind') {
    return zh ? '回退并重新发送' : 'Rewind and resend'
  }
  if (kind === 'rename') {
    return zh ? '重命名会话' : 'Rename chat'
  }
  if (kind === 'edit') {
    return zh ? '编辑排队消息' : 'Edit queued message'
  }
  return zh ? '删除这条排队消息？' : 'Delete this queued message?'
}
export function editorDescription(kind: Editor['kind'], zh: boolean) {
  if (kind === 'rewind') {
    return zh
      ? '确认后，官方 Codex 和 Orca 将移除这轮及之后的对话，并立即发送下方消息。已写入磁盘的文件会保留。'
      : 'This removes this turn and later history in Codex and Orca, then sends the message below. Files on disk are kept.'
  }
  return zh ? '同步到官方 Codex Desktop。' : 'This updates Codex Desktop.'
}
export async function requestCompact(
  manage: Manage | undefined,
  id: string,
  turnId: string | undefined,
  zh: boolean
) {
  if (!manage || !turnId) {
    throw new Error(actionError('unavailable', zh))
  }
  const result: DesktopResult = await manage({ kind: 'compact', id, turnId }).catch(() => ({
    status: 'unknown' as const
  }))
  if (result.status !== 'ok') {
    throw new Error(actionError(result.status, zh))
  }
  return result.alreadyCompacted === true
}
