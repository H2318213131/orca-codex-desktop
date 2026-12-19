import type { LocalCodexPage } from './contracts/local-codex-history'
import type { Editor } from './contracts/local-codex-actions'

export function codexRewindSurface(
  id: string,
  page: LocalCodexPage | undefined,
  open: (editor: Editor) => void
) {
  const latestTurnId = page?.latestTurnId
  if (
    !latestTurnId ||
    !page?.presentation?.canRewind ||
    page.presentation.modelStatus === 'restricted' ||
    page.activity.lifecycle?.state === 'working' ||
    page.idleQueue?.length ||
    page.hasQuestions ||
    page.presentation.goal?.status === 'active'
  ) {
    return undefined
  }
  const eligibleItemIds = new Set<string>()
  const seen = new Set<string>()
  for (const message of page.messages) {
    if (message.role !== 'user') {
      continue
    }
    const turn = message.id.split('/')[0]
    if (!turn || seen.has(turn)) {
      continue
    }
    seen.add(turn)
    if (
      message.blocks.length === 1 &&
      message.blocks[0]?.type === 'text' &&
      message.blocks[0].text.trim()
    ) {
      eligibleItemIds.add(message.id)
    }
  }
  return {
    eligibleItemIds,
    disabledReason: null,
    async request(key: string) {
      if (!eligibleItemIds.has(key)) {
        return
      }
      const [turnId, itemId] = key.split('/')
      const block = page.messages.find((m) => m.id === key)?.blocks[0]
      if (turnId && itemId && block?.type === 'text') {
        open({
          kind: 'rewind',
          id,
          latestTurnId,
          turnId,
          itemId,
          previous: block.text,
          text: block.text
        })
      }
    }
  }
}
