import type {
  LocalCodexActivity,
  LocalCodexList,
  LocalCodexNoticeKind,
  LocalCodexThread
} from './contracts/local-codex-history'
import { sliceAtGraphemeCodeUnitLimit } from '../text/surrogate-safe-text-slice'

function completionTitle(row: LocalCodexThread) {
  const title = row.title.replace(/\s+/g, ' ').trim()
  if (
    !title ||
    title === row.id ||
    title === row.project ||
    /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(title)
  ) {
    return undefined
  }
  return title.length > 60 ? `${sliceAtGraphemeCodeUnitLimit(title, 59)}…` : title
}

function signals(activity?: LocalCodexActivity) {
  const events: { kind: LocalCodexNoticeKind; at?: number; key: string }[] = []
  if (!activity) {
    return events
  }
  const { state, question } = activity
  if (
    state === 'done' ||
    state === 'failed' ||
    state === 'permission' ||
    (state === 'waiting' && !question)
  ) {
    events.push({
      kind: state,
      at: activity.at,
      key: `${state}:${activity.lifecycle?.turnId ?? activity.at}`
    })
  }
  if (question && state !== 'permission') {
    events.push({ kind: 'waiting', at: question.at, key: `question:${question.id}` })
  }
  return events
}
export function localCodexChanges(
  previous: LocalCodexList,
  current: LocalCodexList,
  since: number
) {
  if (!current.desktop || !previous.desktop) {
    return []
  }
  const prior = new Map(previous.threads.map((row) => [row.id, signals(row.activity)]))
  return current.threads.flatMap((row) => {
    if (row.archived || row.access) {
      return []
    }
    return signals(row.activity)
      .filter(
        (next) =>
          next.at !== undefined &&
          next.at >= since &&
          !prior.get(row.id)?.some((old) => old.key === next.key)
      )
      .map((next) => ({
        id: row.id,
        kind: next.kind,
        key: JSON.stringify([row.id, next.key]),
        title: next.kind === 'done' || next.kind === 'failed' ? completionTitle(row) : undefined
      }))
  })
}
export function noticeLabel(kind: LocalCodexNoticeKind, zh: boolean) {
  switch (kind) {
    case 'waiting':
      return zh ? 'Codex 有问题等你回答' : 'Codex has a question'
    case 'permission':
      return zh ? 'Codex 等待审批' : 'Codex needs approval'
    case 'failed':
      return zh ? 'Codex 任务失败' : 'Codex task failed'
    case 'done':
      return zh ? 'Codex 任务已完成' : 'Codex task finished'
  }
}
