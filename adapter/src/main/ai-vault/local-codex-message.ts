import { originalImageKey } from '../../shared/ai-vault/local-codex-images'
import { asRecord } from './parsing/session-record-fields'
import { createHash } from 'node:crypto'
import { readableQuestionMessage } from './local-codex-question-history'
import type { PendingQuestions } from './local-codex-question-history'
import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import type { LocalCodexPage } from '../../shared/ai-vault/contracts/local-codex-history'
import type { Checkpoint } from './local-codex-append'
import { savedActivity, type savedEvent } from './local-codex-activity'
import type { NativeChatBlock } from '../../shared/native-chat/native-chat-types'
import { boundLegacyImportBlock } from '../native-chat/agent-session-journal/item-lifecycle/journal-payload-bounds'

export function displayBlocks(input: NativeChatBlock[], inlinePreviews = false) {
  let partial = false
  const blocks: NativeChatBlock[] = []
  let remaining = 512 * 1024
  for (const block of input) {
    if (remaining < 1024) {
      partial = true
      break
    }
    if (
      block.type === 'image-ref' &&
      inlinePreviews &&
      typeof block.url === 'string' &&
      originalImageKey.test(block.url) &&
      block.url.length <= remaining
    ) {
      blocks.push({ type: 'image-ref', url: block.url, ...(block.alt ? { alt: block.alt } : {}) })
      remaining -= block.url.length
      continue
    }
    if (block.type === 'image-ref') {
      partial = true
      blocks.push({ type: 'text', text: '[Attachment]' })
      remaining -= 64
      continue
    }
    const bounded = boundLegacyImportBlock(block, {
      inlineHeadBytes: Math.min(128 * 1024, Math.floor(remaining / 8))
    })
    const size = Buffer.byteLength(JSON.stringify(bounded))
    if (size > remaining) {
      partial = true
      break
    }
    if (size !== Buffer.byteLength(JSON.stringify(block))) {
      partial = true
    }
    remaining -= size
    blocks.push(bounded)
  }
  return { blocks, partial }
}

export function messageBytes(message: NativeChatMessage) {
  return Buffer.byteLength(JSON.stringify(message))
}

export function appendLocalMessage(
  messages: NativeChatMessage[],
  message: NativeChatMessage,
  fallback: string,
  bytes: number,
  transcriptOrder: number
) {
  const display = displayBlocks(readableQuestionMessage(message).blocks)
  const row = {
    ...message,
    transcriptOrder,
    id: createHash('sha256').update(fallback).digest('hex'),
    blocks: display.blocks
  }
  messages.push(row)
  bytes += messageBytes(row)
  while (messages.length > 1000 || bytes > 8 * 1024 * 1024) {
    bytes -= messageBytes(messages.shift()!)
  }
  return { bytes, partial: display.partial }
}

export type Window = {
  presentation: NonNullable<LocalCodexPage['presentation']>
  questions: PendingQuestions
  deliveries: Map<string, { turn: string; state: LocalCodexPage['deliveries'][string] }>
  checkpoint?: Checkpoint
  appendedFrom?: string
  last?: { kind: string; role: string; body: string }
  scope: string
  root: string
  id: string
  files: Map<string, string>
  revision: string
  evidence: ReturnType<typeof savedEvent>
  end: number
  messages: LocalCodexPage['messages']
  partial: boolean
}
export function page(window: Window, end: number): LocalCodexPage {
  const start = window.end - window.messages.length
  let index = end - start,
    bytes = 0
  while (index > 0 && end - start - index < 80) {
    const next = messageBytes(window.messages[index - 1])
    if (bytes + next > 1024 * 1024) {
      break
    }
    bytes += next
    index--
  }
  return {
    revision: window.revision,
    presentation: window.presentation,
    hasQuestions: window.questions.size > 0,
    deliveries: Object.fromEntries(
      [...window.deliveries].map(([request, item]) => [request, item.state])
    ),
    appendedFrom: window.appendedFrom,
    activity: savedActivity(window.evidence),
    messages: window.messages.slice(index, end - start),
    older: start + index > 0 ? { before: start + index, revision: window.revision } : null,
    partial: window.partial
  }
}

export function recordDelivery(
  deliveries: Window['deliveries'],
  id: string,
  payload: Record<string, unknown>
) {
  if (typeof payload.turn_id !== 'string' || (payload.thread_id && payload.thread_id !== id)) {
    return
  }
  const item = asRecord(payload.item)
  if (
    payload.type === 'item_completed' &&
    item?.type === 'UserMessage' &&
    typeof item.client_id === 'string' &&
    (!payload.thread_id || payload.thread_id === id)
  ) {
    deliveries.set(item.client_id, { turn: payload.turn_id, state: 'received' })
    if (deliveries.size > 64) {
      const first = deliveries.keys().next().value
      if (first) {
        deliveries.delete(first)
      }
    }
  }
  const outcome =
    payload.type === 'turn_aborted'
      ? 'interrupted'
      : payload.type === 'task_failed'
        ? 'failed'
        : payload.type === 'task_complete'
          ? payload.error == null
            ? 'completed'
            : 'failed'
          : null
  if (outcome) {
    for (const [request, delivery] of deliveries) {
      if (delivery.turn === payload.turn_id) {
        deliveries.set(request, { ...delivery, state: outcome })
      }
    }
  }
}
