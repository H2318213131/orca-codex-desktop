import type { LocalCodexPage } from './contracts/local-codex-history'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat/native-chat-types'
import { mergeNativeChatMessages } from '../native-chat/transcript/streaming/native-chat-merge'

// Keep temporary output out of the revision, paging cursor and durable message history.
export function liveCodexMessages(page: LocalCodexPage) {
  const rows = streamingMessages(page)
  const pending = page.pendingInput
  if (!pending || page.deliveries[pending.id]) {
    return rows
  }
  return [
    ...rows,
    {
      id: pending.id,
      role: 'user',
      source: 'transcript',
      timestamp: pending.at,
      blocks: [{ type: 'text', text: pending.text }],
      pendingSend: 'active',
      deliveryState: 'pending'
    } satisfies NativeChatMessage
  ]
}
function streamingMessages(page: LocalCodexPage) {
  const { messages, streams, activity, latestTurnId } = page
  if (!streams?.length || activity.lifecycle?.state !== 'working') {
    return messages
  }
  const incoming: NativeChatMessage[] = []
  for (const row of streams) {
    if (!row.text || row.turnId !== latestTurnId || row.turnId !== activity.lifecycle.turnId) {
      continue
    }
    const id = `${row.turnId}/${row.itemId}`
    const current = messages.findLast((message) => message.id === id)
    if (current && current.role !== 'assistant') {
      continue
    }
    let blocks: NativeChatBlock[]
    if (row.command === undefined) {
      const first = current?.blocks[0]
      if (
        first &&
        (first.type !== 'text' ||
          current?.blocks.length !== 1 ||
          first.text.length >= row.text.length ||
          !row.text.startsWith(first.text))
      ) {
        continue
      }
      blocks = [{ type: 'text', text: row.text }]
    } else {
      const call = current?.blocks[0]
      if (call && (call.type !== 'tool-call' || call.state !== 'running')) {
        continue
      }
      const output = current?.blocks.find((block) => block.type === 'tool-result')
      if (
        output &&
        (output.output.length >= row.text.length || !row.text.startsWith(output.output))
      ) {
        continue
      }
      blocks = [
        call ?? {
          type: 'tool-call',
          name: 'shell',
          input: { command: row.command },
          callId: row.itemId,
          state: 'running'
        },
        { type: 'tool-result', callId: call?.callId ?? row.itemId, output: row.text }
      ]
    }
    incoming.push(
      current
        ? { ...current, blocks }
        : {
            role: 'assistant',
            id,
            source: 'transcript',
            timestamp: row.at,
            blocks
          }
    )
  }
  return mergeNativeChatMessages(messages, incoming)
}
