import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { invokeDesktop } from './local-codex-page'
import { projectPage } from './local-codex-native-page'
import { liveCodexMessages } from '../../shared/ai-vault/local-codex-stream'
import { mergeCodexPage, prependCodexPage } from '../../shared/ai-vault/local-codex-observer'

const turnId = 'turn'
const input = (id: string) => ({ type: 'userMessage', id, content: [{ type: 'text', text: id }] })
const first = input('first')
const steer = input('steer')
const before = {
  type: 'agentMessage',
  id: 'before',
  text: 'Already visible',
  phase: 'final_answer'
}
const after = { ...before, id: 'after', text: 'New reply' }
const invoke = runInNewContext(`(${invokeDesktop})`, { TextEncoder })

async function read(items: unknown[], history: unknown[], status = 'completed', cursor?: string) {
  const turn = { turnId, items, status }
  const client = {
    getConversation: () => ({ turnHistory: { entitiesByKey: { turn } } }),
    sendRequest: async () => ({ data: history.map((item) => ({ turnId, item })).toReversed() })
  }
  const result = await invoke({ client }, 'thread/items/list', {
    threadId: 'chat',
    limit: 60,
    cursor
  })
  const state = status === 'completed' ? 'completed' : 'working'
  return projectPage(
    result,
    {
      state: state === 'completed' ? 'done' : 'working',
      lifecycle: { state, turnId, timestamp: 1 }
    },
    { id: turnId, status }
  ).page
}

it('keeps the interrupted answer above its steer when history omitted it, including on reopen', async () => {
  const items = [first, before, steer, after]
  const history = [first, steer, after]
  const active = await read(items, history, 'inProgress')
  active.streams = [{ turnId, itemId: before.id, text: `${before.text}!`, at: 2 }]
  expect(liveCodexMessages(active).map((m) => m.id)).toEqual([
    'turn/first',
    'turn/before',
    'turn/steer',
    'turn/after'
  ])
  const reopened = await read(items, history)
  expect(reopened.messages.map((m) => m.blocks[0])).toEqual(
    ['first', 'Already visible', 'steer', 'New reply'].map((text) => ({ type: 'text', text }))
  )
  const joined = mergeCodexPage(active, { ...reopened, appendedFrom: active.revision })
  expect(joined.itemIds).toEqual(['turn/first', 'turn/before', 'turn/steer', 'turn/after'])
})

it('uses the accepted steering message identity and deduplicates page overlap', async () => {
  const marker = {
    type: 'steeringUserMessage',
    id: 'temporary',
    serverUserMessageId: steer.id,
    status: 'accepted'
  }
  const items = [first, before, marker, { type: 'steered', id: steer.id }, after]
  const newest = await read(items, [steer, after])
  const older = await read(items, [first, before], 'completed', 'more')
  expect(newest.itemIds).toEqual(['turn/before', 'turn/steer', 'turn/after'])
  expect(
    prependCodexPage({ ...newest, older: { before: 1, revision: 'rev' } }, older, 1)?.messages.map(
      (m) => m.id
    )
  ).toEqual(['turn/first', 'turn/before', 'turn/steer', 'turn/after'])
  const committed = await read(items, [first, steer, before, after])
  expect(committed.itemIds).toEqual(['turn/first', 'turn/before', 'turn/steer', 'turn/after'])
})

it('keeps work started before successive steers in place without importing unrelated Desktop items', async () => {
  const command = { type: 'commandExecution', id: 'cmd', command: 'echo test', status: 'completed' }
  const another = input('second-steer')
  const final = { ...after, id: 'final' }
  const items = [first, command, steer, before, another, final]
  const page = await read(items, [first, steer, command, another, final])
  expect(page.itemIds).toEqual([
    'turn/first',
    'turn/cmd',
    'turn/steer',
    'turn/before',
    'turn/second-steer',
    'turn/final'
  ])
  const unrelated = await read(items, [first, input('unmatched'), final])
  expect(unrelated.itemIds).toEqual(['turn/first', 'turn/unmatched', 'turn/final'])
})
