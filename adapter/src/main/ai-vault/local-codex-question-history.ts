import {
  CODEX_ASYNC_QUESTION_TOOL,
  parseCodexAsyncQuestionsInput
} from '../../shared/native-chat/input/questions/codex-async-question-input'
import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import { asRecord } from './parsing/session-record-fields'
import { parseJsonObject } from './parsing/session-json-object'

const open = '<send_user_message_question_reply>'
const close = '</send_user_message_question_reply>'
const tool = (name: unknown) =>
  name === CODEX_ASYNC_QUESTION_TOOL || name === `functions.${CODEX_ASYNC_QUESTION_TOOL}`
const object = (value: unknown) =>
  typeof value === 'string' ? parseJsonObject(value) : asRecord(value)
type Question = { id: string; question: string; options: { label: string }[] }
export type PendingQuestions = Map<string, Question[]>

function questions(input: unknown, call: string): Question[] {
  const raw = object(input)
  if (
    !Array.isArray(raw?.questions) ||
    raw.questions.length > 64 ||
    raw.questions.some((q) => asRecord(q)?.isSecret === true)
  ) {
    return []
  }
  const parsed = parseCodexAsyncQuestionsInput(raw)
  if (!parsed || parsed.questions.length !== raw.questions.length) {
    return []
  }
  return parsed.questions.map((q, index) => ({
    id: JSON.stringify([CODEX_ASYNC_QUESTION_TOOL, call, index]),
    question: q.question,
    options: q.options
  }))
}

function replies(text: string) {
  let body = text.trim()
  if (body.startsWith('# Context from my IDE setup:')) {
    body =
      body
        .split(/\r?\n## My request for Codex:\r?\n/)
        .at(-1)
        ?.trim() ?? ''
  }
  if (!body.startsWith(open) || !body.endsWith(close)) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(body.slice(open.length, -close.length))
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return rows.flatMap((item) => {
      const row = asRecord(item)
      if (
        typeof row?.questionItemId !== 'string' ||
        typeof row.question !== 'string' ||
        typeof row.answer !== 'string'
      ) {
        return []
      }
      const identity: unknown = JSON.parse(row.questionItemId)
      if (
        !Array.isArray(identity) ||
        identity.length !== 3 ||
        identity[0] !== CODEX_ASYNC_QUESTION_TOOL ||
        typeof identity[1] !== 'string' ||
        !Number.isSafeInteger(identity[2]) ||
        identity[2] < 0
      ) {
        return []
      }
      return [{ id: row.questionItemId, question: row.question, answer: row.answer }]
    })
  } catch {
    return []
  }
}

export function encodeQuestionReply(questions: Question[], answers: string[]) {
  return [
    open,
    JSON.stringify(
      questions.map(({ id, question }, index) => ({
        questionItemId: id,
        question,
        answer: answers[index]
      }))
    ),
    close
  ].join('\n')
}

function userText(payload: Record<string, unknown>) {
  const item = asRecord(payload.item)
  if (payload.type === 'user_message' && typeof payload.message === 'string') {
    return payload.message
  }
  const content =
    payload.type === 'item_completed' && item?.type === 'UserMessage'
      ? item.content
      : payload.type === 'message' && payload.role === 'user'
        ? payload.content
        : null
  if (!Array.isArray(content)) {
    return ''
  }
  return content
    .map((part) => asRecord(part)?.text)
    .filter((t): t is string => typeof t === 'string')
    .join('\n')
}

// Only the selected transcript contributes actionable questions. Older pages and parent histories are display-only.
export function observeQuestions(
  pending: PendingQuestions,
  record: Record<string, unknown> | null
): 'acknowledgement' | undefined {
  const p = asRecord(record?.payload)
  if (!p) {
    return
  }
  const call = p.call_id
  if (record?.type === 'response_item' && typeof call === 'string') {
    if (
      p.type === 'function_call' &&
      tool(p.name) &&
      (!p.namespace || p.namespace === 'functions')
    ) {
      if (['failed', 'cancelled', 'canceled'].includes(String(p.status))) {
        pending.delete(call)
        return
      }
      const rows = questions(p.arguments, call)
      if (rows.length && !pending.has(call)) {
        pending.set(call, rows)
        if (pending.size > 64) {
          pending.delete(pending.keys().next().value!)
        }
      }
    } else if (p.type === 'function_call_output' && pending.has(call)) {
      const result = object(p.output)
      if (result?.accepted === true) {
        return 'acknowledgement'
      }
      if (
        result?.accepted === false ||
        result?.error ||
        result?.cancelled === true ||
        result?.status === 'cancelled' ||
        result?.status === 'canceled'
      ) {
        pending.delete(call)
      }
    }
  }
  if (!pending.size) {
    return
  }
  if (p.type === 'turn_aborted' || p.type === 'task_failed') {
    pending.clear()
    return
  }
  const text = userText(p)
  if (!text.trim()) {
    return
  }
  if (!text.includes(open)) {
    if (p.type === 'item_completed' || p.type === 'user_message') {
      pending.clear()
    }
    return
  }
  for (const reply of replies(text)) {
    for (const [key, rows] of pending) {
      const left = rows.filter((q) => q.id !== reply.id || q.question !== reply.question)
      if (!left.length) {
        pending.delete(key)
      } else if (left.length !== rows.length) {
        pending.set(key, left)
      }
    }
  }
  return undefined
}

export function readableQuestionMessage(message: NativeChatMessage): NativeChatMessage {
  const blocks = message.blocks.map((block) => {
    if (block.type === 'tool-call' && tool(block.name) && block.callId) {
      const rows = questions(block.input, block.callId)
      if (rows.length) {
        return { type: 'text' as const, text: rows.map((q) => q.question).join('\n\n') }
      }
    }
    if (message.role === 'user' && block.type === 'text' && block.text.includes(open)) {
      const rows = replies(block.text)
      if (rows.length) {
        return {
          type: 'text' as const,
          text: rows
            .map((q) => `> ${q.question.replaceAll(/[\r\n]+/g, ' ')}\n\n${q.answer}`)
            .join('\n\n')
        }
      }
    }
    return block
  })
  return { ...message, blocks }
}
