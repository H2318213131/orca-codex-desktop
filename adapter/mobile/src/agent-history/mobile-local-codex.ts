import { details, threadGoal } from '../../../src/shared/ai-vault/contracts/local-codex-details'
import {
  originalImageKey,
  readOriginalImage
} from '../../../src/shared/ai-vault/local-codex-images'
import { interactionSchema } from '../../../src/shared/ai-vault/contracts/local-codex-questions'
import {
  desktopResult,
  type DesktopAction
} from '../../../src/shared/ai-vault/contracts/local-codex-actions'
import {
  localCodexModels,
  nextTurnSettings,
  modelSelection,
  type ModelChange
} from '../../../src/shared/ai-vault/contracts/local-codex-model'
import * as z from 'zod'
import { recentRanges } from '../../../src/shared/ai-vault/local-codex-recent'
import { AGENT_LIST_STATUS_RANK } from '../../../src/shared/agent-status/presentation/agent-list-status'
import type {
  LocalCodexAction,
  LocalCodexCursor
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import {
  NATIVE_CHAT_ROLES,
  NATIVE_CHAT_SOURCES,
  type NativeChatMessage
} from '../../../src/shared/native-chat/native-chat-types'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { defineRpcOperation, runRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const activity = z.object({
  question: z
    .object({ id: z.string(), at: z.number(), continued: z.boolean().optional() })
    .optional(),
  compacting: z.boolean().optional(),
  compacted: z.boolean().optional(),
  state: z.custom<keyof typeof AGENT_LIST_STATUS_RANK>(
    (v) => typeof v === 'string' && Object.hasOwn(AGENT_LIST_STATUS_RANK, v)
  ),
  at: z.number().optional(),
  lifecycle: z
    .object({
      state: z.enum(['working', 'completed', 'interrupted']),
      turnId: z.string(),
      timestamp: z.number().nullable()
    })
    .optional()
})
const list = z.object({
  recentRange: z.enum(recentRanges).optional(),
  workspaceView: z.boolean().optional(),
  desktop: z.boolean(),
  noticePolicy: z
    .object({ done: z.boolean(), waiting: z.boolean(), suppressWhenFocused: z.boolean() })
    .optional(),
  skipped: z.number(),
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      root: z.string(),
      merged: z.boolean().optional(),
      revision: z.string().optional()
    })
  ),
  threads: z.array(
    z.object({
      id: z.string(),
      project: z.string(),
      workspace: z
        .object({
          path: z.string(),
          repo: z.string().optional(),
          label: z.string(),
          missing: z.boolean().optional()
        })
        .optional(),
      title: z.string(),
      archived: z.boolean(),
      updated: z.number(),
      group: z.string().optional(),
      order: z.number().optional(),
      pinned: z.boolean().optional(),
      sideParent: z.uuid().optional(),
      activity: activity.optional(),
      access: z.enum(['restricted', 'unavailable']).optional()
    })
  )
})
const block = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('image-ref'),
    url: z.union([
      z.string().regex(originalImageKey),
      z.string().startsWith('data:image/jpeg;base64,')
    ]),
    alt: z.string().optional()
  }),
  z.looseObject({ type: z.literal('text'), text: z.string() }),
  z.looseObject({ type: z.literal('tool-call'), name: z.string(), input: z.unknown() }),
  z.looseObject({ type: z.literal('tool-result'), output: z.string() }),
  z.looseObject({
    type: z.literal('subagent-group'),
    groupId: z.string(),
    agents: z.array(z.looseObject({ id: z.string(), label: z.string(), state: z.string() }))
  }),
  z.looseObject({
    type: z.literal('subagent'),
    groupId: z.string(),
    id: z.string(),
    label: z.string(),
    state: z.string()
  }),
  z.looseObject({
    type: z.literal('background-task'),
    taskId: z.string(),
    label: z.string(),
    kind: z.string(),
    state: z.string()
  })
])
const message = z.looseObject({
  id: z.string(),
  role: z.enum(NATIVE_CHAT_ROLES),
  source: z.enum(NATIVE_CHAT_SOURCES),
  timestamp: z.number().nullable(),
  blocks: z.array(block)
})
const page = z.object({
  idleQueue: interactionSchema.shape.queue.optional(),
  title: z.string().optional(),
  latestTurnId: z.string().optional(),
  canContinue: z.boolean().optional(),
  hasQuestions: z.boolean().optional(),
  presentation: z
    .object({
      contextTurnWindow: z
        .object({ turn: z.string(), left: z.array(z.number().min(0).max(100)) })
        .optional(),
      contextReminder: z
        .object({ turn: z.string(), ceiling: z.number().min(0).max(100) })
        .optional(),
      details: details.optional(),
      modelStatus: z.enum(['restricted', 'empty', 'unavailable']).optional(),
      models: localCodexModels.optional(),
      settings: nextTurnSettings.optional(),
      canRewind: z.boolean().optional(),
      goal: threadGoal.nullable().optional(),
      model: z.string().optional(),
      effort: z.string().optional(),
      tokens: z.object({ used: z.number(), limit: z.number() }).optional()
    })
    .optional(),
  revision: z.string(),
  itemIds: z.array(z.string()).optional(),
  appendedFrom: z.string().optional(),
  activity,
  partial: z.boolean(),
  older: z.object({ before: z.int().positive(), revision: z.string() }).nullable(),
  deliveries: z.record(z.string(), z.enum(['received', 'completed', 'interrupted', 'failed'])),
  messages: z.array(z.custom<NativeChatMessage>((value) => message.safeParse(value).success))
})
const catalog = defineRpcOperation({
  name: 'aiVault.local-codex-list',
  method: 'aiVault.localCodexList',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-list', list)
})
const transcript = defineRpcOperation({
  name: 'aiVault.local-codex-read',
  method: 'aiVault.localCodexRead',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-read', z.object({ activity, page: page.optional() }))
})
export const readCatalog = (client: RpcClient) => runRpcOperation(client, catalog, {})
const updateFollowUps = defineRpcOperation({
  name: 'settings.local-codex-follow-ups',
  method: 'settings.update',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant(
    'local-codex-follow-ups',
    z.object({ settings: z.object({ nativeChatQueueFollowUps: z.boolean() }) })
  )
})
export async function setQueueFollowUps(client: RpcClient, queue: boolean) {
  const result = await runRpcOperation(
    client,
    updateFollowUps,
    { nativeChatQueueFollowUps: queue },
    { failWhenDisconnected: true }
  )
  return result.settings.nativeChatQueueFollowUps === queue
}
const send = defineRpcOperation({
  name: 'aiVault.local-codex-send',
  method: 'aiVault.localCodexSend',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant(
    'local-codex-send',
    z.enum([
      'queued',
      'started',
      'steered',
      'stopping',
      'unknown',
      'offline',
      'unavailable',
      'invalid'
    ])
  )
})
export function sendToDesktop(
  client: RpcClient,
  id: string,
  request: string,
  text: string,
  action?: LocalCodexAction,
  imagePaths?: string[]
) {
  return runRpcOperation(
    client,
    send,
    { id, request, text, action, ...(imagePaths?.length ? { imagePaths } : {}) },
    { failWhenDisconnected: true, timeoutMs: action?.mode === 'continue' ? 100000 : 45000 }
  )
}
export function readTranscript(
  client: RpcClient,
  id: string,
  version?: { cursor: LocalCodexCursor } | { revision: string }
) {
  return runRpcOperation(client, transcript, { id, ...version })
}
const changeModel = defineRpcOperation({
  name: 'aiVault.local-codex-model',
  method: 'aiVault.localCodexModel',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-model', z.object({ selection: modelSelection.nullable() }))
})
export async function setDesktopModel(client: RpcClient, change: ModelChange) {
  return (
    await runRpcOperation(client, changeModel, change, {
      failWhenDisconnected: true,
      timeoutMs: 20000
    })
  ).selection
}
const manage = defineRpcOperation({
  name: 'aiVault.local-codex-manage',
  method: 'aiVault.localCodexManage',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant('local-codex-manage', desktopResult)
})
export function manageDesktop(client: RpcClient, action: DesktopAction) {
  return runRpcOperation(client, manage, action, {
    failWhenDisconnected: true,
    timeoutMs: [
      'fork',
      'sideChat',
      'rewind',
      'goal',
      'addProject',
      'createChat',
      'createProjectlessChat'
    ].includes(action.kind)
      ? 100000
      : 22000
  })
}
const imageRead = defineRpcOperation({
  name: 'aiVault.local-codex-image',
  method: 'aiVault.localCodexRead',
  acceptance: 'require-result-or-throw-message',
  barrier: 'on-settle',
  read: rpcResultVariant(
    'local-codex-image',
    z.object({ mime: z.string(), data: z.string(), total: z.int() })
  )
})
export function readCodexOriginal(client: RpcClient, id: string, key: string, signal: AbortSignal) {
  return readOriginalImage(
    key,
    (offset) =>
      runRpcOperation(
        client,
        imageRead,
        { id, image: { key, offset } },
        { failWhenDisconnected: true, timeoutMs: 20000 }
      ),
    signal
  )
}
