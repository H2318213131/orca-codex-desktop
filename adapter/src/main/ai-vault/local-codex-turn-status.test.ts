import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { invokeDesktop } from './local-codex-page'
import { catalogActivity } from './local-codex-native-page'
import { visibleCodexState } from '../../shared/ai-vault/contracts/local-codex-history'

it('resolves a stale summary question against the matching live turn without exporting message content', async () => {
  const question = {
    type: 'agentMessage',
    id: 'q',
    delivery: 'async',
    questions: [{ title: 'private' }],
    completedAtMs: 100
  }
  const summary = { id: 'turn', status: 'inProgress', items: [question] }
  const items: unknown[] = [question]
  const client = {
    sendRequest: async () => ({ data: [summary] }),
    getConversation: async () => ({
      turnHistory: {
        entitiesByKey: { a: { turnId: 'turn', items }, b: { turnId: 'other', items: [question] } }
      }
    })
  }
  const invoke = runInNewContext(`(${invokeDesktop})`)
  async function read() {
    const result = await invoke({ client }, 'thread/turns/list', {
      threadId: 'chat',
      itemsView: 'summary',
      limit: 1
    })
    expect(JSON.stringify(result)).not.toContain('private')
    return catalogActivity({ type: 'active' }, result.data[0], 100)
  }
  expect(visibleCodexState(await read())).toBe('waiting')
  items.push({ type: 'commandExecution' })
  const resumed = await read()
  expect(visibleCodexState(resumed)).toBe('working')
  expect(resumed.question?.id).toBe('q')
  items.push({ type: 'userMessage' })
  const answered = await read()
  expect(visibleCodexState(answered)).toBe('working')
  expect(answered.question).toBeUndefined()
  items.push({ ...question, id: 'next' })
  expect(visibleCodexState(await read())).toBe('waiting')
})
