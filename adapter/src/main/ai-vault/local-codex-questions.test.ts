import { it, expect, vi } from 'vitest'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalCodexHistory } from './local-codex-history'
import { createQuestionApi } from './local-codex-questions'
import type { VerifiedLocalCodex } from './local-codex-send'

const id = '00000000-0000-4000-8000-000000000001'
const turnId = '00000000-0000-4000-8000-000000000002'
it('binds a single approval to the current command even when Desktop reuses the same request id', async () => {
  let command = 'echo first'
  const decisions: unknown[] = []
  const api = createQuestionApi({
    history: {
      questionState: async () => ({
        questions: new Map(),
        activity: { state: 'permission', lifecycle: { turnId, state: 'working', timestamp: 1 } }
      })
    },
    verify: async (_id, _turn, fn) =>
      fn({
        turnId,
        getRequests: async () => [
          {
            id: 1,
            method: 'item/commandExecution/requestApproval',
            params: { command, turnId, threadId: id }
          }
        ],
        replyDecision: async (_request, _expected, response) => {
          decisions.push(response)
          return true
        },
        replyWithOptionPickerResponse: async () => false,
        replyWithUserInputResponse: async () => false
      }),
    send: async () => {
      throw new Error('not a message')
    }
  })
  const card = (await api.current(id)).card!
  command = 'echo changed'
  const first = { id, key: card.key, answers: [{ indices: [0] }] }
  expect(await api.answer(first)).toBe('stale')
  expect(decisions).toEqual([])
  const next = { ...first, key: (await api.current(id)).card!.key, decision: 'accept' as const }
  expect(await api.answer({ ...next, decision: 'decline' })).toBe('invalid')
  expect(await api.answer({ ...next, decision: undefined })).toBe('invalid')
  await Promise.all([api.answer(next), api.answer(next)])
  expect(decisions).toEqual(['accept'])
})
const line = (type: string, payload: Record<string, unknown>) =>
  `${JSON.stringify({ timestamp: '2026-01-01T00:00:00.000Z', type, payload })}\n`
const event = (type: string, extra: Record<string, unknown> = {}) =>
  line('event_msg', { type, turn_id: turnId, ...extra })
const call = line('response_item', {
  type: 'function_call',
  name: 'functions.request_user_input_async',
  call_id: 'call_one',
  arguments: JSON.stringify({
    questions: [{ title: 'Pick', options: ['A', 'B'] }, { title: 'Note' }]
  })
})
const accepted = line('response_item', {
  type: 'function_call_output',
  call_id: 'call_one',
  output: '{"accepted":true}'
})
const answer = (i: number, question: string, value: string) => ({
  questionItemId: JSON.stringify(['request_user_input_async', 'call_one', i]),
  question,
  answer: value
})
const envelope = (item: ReturnType<typeof answer>) =>
  `<send_user_message_question_reply>\n${JSON.stringify([item])}\n</send_user_message_question_reply>`
async function fixture(
  run: (history: ReturnType<typeof createLocalCodexHistory>, path: string) => Promise<void>
) {
  const root = await mkdtemp(join(tmpdir(), 'orca-question-'))
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-01-01T00:00:01Z'))
  try {
    await mkdir(join(root, 'sessions'))
    const path = join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id}.jsonl`)
    await writeFile(path, line('session_meta', { id }) + event('task_started'))
    await run(createLocalCodexHistory(root, false), path)
  } finally {
    clock.mockRestore()
    await rm(root, { recursive: true, force: true })
  }
}
it('keeps async questions beyond the page, preserves original indexes after a partial answer and retires the card on a native reply', () =>
  fixture(async (history, path) => {
    await appendFile(
      path,
      call + accepted + event('agent_message', { message: 'still working' }).repeat(90)
    )
    const sent: unknown[] = []
    const api = createQuestionApi({
      history,
      verify: async () => {
        throw new Error('no blocking request')
      },
      send: async (_id, _request, text, action) => {
        sent.push({ text, action })
        return 'steered'
      }
    })
    const first = (await api.current(id)).card
    expect(first?.questions.map((q) => q.question)).toEqual(['Pick', 'Note'])
    await appendFile(path, event('user_message', { message: envelope(answer(0, 'Pick', 'A')) }))
    const next = (await api.current(id)).card
    expect(next?.questions.map((q) => q.question)).toEqual(['Note'])
    const answers = [{ indices: [], other: 'Keep this' }]
    expect(await api.answer({ id, key: first!.key, answers })).toBe('stale')
    expect(await api.answer({ id, key: next!.key, answers })).toBe('submitted')
    expect(await api.answer({ id, key: next!.key, answers })).toBe('submitted')
    const text = envelope(answer(1, 'Note', 'Keep this'))
    expect(sent).toEqual([{ text, action: { mode: 'steer', turnId } }])
    await appendFile(path, event('user_message', { message: text }))
    expect((await api.current(id)).card).toBeNull()
    expect((await history.read(id)).messages.at(-1)?.blocks).toEqual([
      { type: 'text', text: '> Note\n\nKeep this' }
    ])
  }))
it('answers a live request once by its original numeric id, refuses a withdrawn request and keeps secrets out of cards', () =>
  fixture(async (history) => {
    const params = {
      threadId: id,
      turnId,
      questions: [
        { id: 'one', question: 'Pick', options: [{ label: 'Yes', description: 'Proceed' }] },
        { id: 'two', question: 'Reason', options: null }
      ]
    }
    const request = { id: 7, method: 'item/tool/requestUserInput', params }
    let requests: Record<string, unknown>[] = [request]
    const sent: unknown[] = []
    const peer: VerifiedLocalCodex = {
      turnId,
      getRequests: async () => requests,
      getQueue: async () => [{ messageId: 'next', text: 'Queued for later' }],
      replyWithUserInputResponse: async (key, response) => {
        sent.push({ key, response })
        return true
      },
      replyWithOptionPickerResponse: async () => false
    }
    const api = createQuestionApi({
      history,
      verify: async (_id, _turn, fn) => fn(peer),
      send: async () => {
        throw new Error('unexpected text send')
      }
    })
    const snapshot = await api.current(id)
    expect(snapshot.queue).toEqual([{ messageId: 'next', text: 'Queued for later' }])
    const card = snapshot.card
    const input = {
      id,
      key: card!.key,
      answers: [{ indices: [0] }, { indices: [], other: 'because' }]
    }
    expect(
      await api.answer({ ...input, answers: [{ indices: [], other: 'forged' }, input.answers[1]] })
    ).toBe('invalid')
    requests = [{ ...request, id: 8 }]
    expect(await api.answer(input)).toBe('stale')
    requests = [request]
    await Promise.all([api.answer(input), api.answer(input)])
    expect(sent).toEqual([
      {
        key: 7,
        response: { answers: { one: { answers: ['Yes'] }, two: { answers: ['because'] } } }
      }
    ])
    requests = [
      {
        ...request,
        params: { ...params, questions: [{ id: 'secret', question: 'Secret', isSecret: true }] }
      }
    ]
    expect((await api.current(id)).card).toBeNull()
  }))
it('uses the option picker response for multiple choices and free text', () =>
  fixture(async (history) => {
    const sent: unknown[] = []
    const peer: VerifiedLocalCodex = {
      turnId,
      getRequests: async () => [
        {
          id: 'picker',
          method: 'item/tool/requestOptionPicker',
          params: {
            threadId: id,
            turnId,
            question: 'Which?',
            allowMultiple: true,
            options: [{ label: 'A' }, { label: 'B' }]
          }
        }
      ],
      replyWithUserInputResponse: async () => false,
      replyWithOptionPickerResponse: async (key, response) => {
        sent.push({ key, response })
        return true
      }
    }
    const api = createQuestionApi({
      history,
      verify: async (_id, _turn, fn) => fn(peer),
      send: async () => 'offline'
    })
    const card = (await api.current(id)).card
    expect(card?.questions[0]?.multiSelect).toBe(true)
    await api.answer({ id, key: card!.key, answers: [{ indices: [0, 1], other: 'More' }] })
    expect(sent).toEqual([
      {
        key: 'picker',
        response: { action: 'submit', selectedOptions: ['A', 'B'], freeformAnswer: 'More' }
      }
    ])
  }))
