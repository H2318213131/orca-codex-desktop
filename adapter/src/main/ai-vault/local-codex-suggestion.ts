import { readPromptSuggestionText } from '../native-chat/agent-session-wire/publication/subscribers/agent-session-prompt-suggestion-text'
import { latest, settings, verify } from './local-codex-verified'

export async function readDesktopSuggestion(
  threadId: string,
  turnId: string
): Promise<string | null> {
  const config = settings()
  const peer = await config.connect()
  try {
    const { status } = await verify(config.home, threadId, peer.call)
    if (status.type !== 'idle' && status.type !== 'notLoaded') {
      return null
    }
    const turn = await latest(peer.call, threadId)
    if (turn.id !== turnId || turn.status !== 'completed') {
      return null
    }
    const result = await peer.call('suggestion', { threadId, turnId })
    return readPromptSuggestionText(result.text)
  } finally {
    peer.close()
  }
}
