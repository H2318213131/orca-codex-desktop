import { routeNativeChatHref } from '../native-chat/file-access/native-chat-href-routing'
import type { LocalCodexPage } from './contracts/local-codex-history'
import { nativeChatUserMessagePreview } from '../agent-session/view/messages/agent-session-conversation-outline'
import {
  nativeChatTurnDiffs,
  type NativeChatTurnDiff
} from '../native-chat/tools/native-chat-turn-diffs'
export function loadedTurns(list: LocalCodexPage['messages'], changes: boolean) {
  const keys = list.map((m) => m.id.split('/')[0]!)
  const names = new Map<string, string>()
  list.forEach((m, i) => {
    if (m.role === 'user' && !names.has(keys[i]!)) {
      names.set(keys[i]!, nativeChatUserMessagePreview(m).text.slice(0, 120))
    }
  })

  return {
    names,
    diffs: changes ? nativeChatTurnDiffs(list, keys) : new Map<string, NativeChatTurnDiff>()
  }
}
export function usageRows(page: LocalCodexPage | undefined, t: (cn: string, en: string) => string) {
  const details = page?.presentation?.details
  const rows: { key?: string; label: string; note?: string }[] = []
  const tokens = page?.presentation?.tokens
  if (tokens) {
    rows.push({
      label: t('上下文占用', 'Context'),
      note: `${tokens.used.toLocaleString()} / ${tokens.limit.toLocaleString()}`
    })
  }
  for (const [key, label] of [
    ['last', t('最近一次模型调用', 'Last model call')],
    ['total', t('会话累计', 'Chat total')]
  ] as const) {
    const counts = details?.usage?.[key]
    if (!counts) {
      continue
    }
    const fields = [
      ['totalTokens', t('合计', 'Total')],
      ['inputTokens', t('输入', 'Input')],
      ['cachedInputTokens', t('缓存读取', 'Cache read')],
      ['cacheWriteInputTokens', t('缓存写入', 'Cache write')],
      ['outputTokens', t('输出', 'Output')],
      ['reasoningOutputTokens', t('推理', 'Reasoning')]
    ] as const
    rows.push({ label })
    for (const [field, name] of fields) {
      if (counts[field] !== undefined) {
        rows.push({ key: `${key}-${field}`, label: name, note: counts[field].toLocaleString() })
      }
    }
  }
  rows.push({
    label: t(
      '仅显示官方返回的数据。一次回合可能包含多次调用，缓存和推理不重复计入合计。',
      'Only reported values are shown. A turn may include several calls. Cache and reasoning can overlap totals.'
    )
  })

  return rows
}
export function changedRows(
  history: ReturnType<typeof loadedTurns>,
  t: (cn: string, en: string) => string,
  open: (file: NativeChatTurnDiff['files'][number]) => void
) {
  const rows: { key?: string; label: string; note?: string; press?: () => void }[] = []
  for (const [turn, diff] of [...history.diffs].toReversed()) {
    rows.push({
      key: turn,
      label: history.names.get(turn) || turn.slice(0, 8),
      note: `${diff.files.length} · +${diff.added} −${diff.removed}`
    })
    for (const file of diff.files) {
      rows.push({
        key: `${turn}/${file.path}`,
        label: file.path,
        note: `+${file.added} −${file.removed}`,
        press: () => open(file)
      })
    }
  }
  if (!rows.length) {
    rows.push({ label: t('已载入的消息中没有文件变更', 'No changes in loaded messages') })
  }
  rows.push({
    label: t(
      '仅统计已载入的回合记录，分页或截断可能使结果不完整。',
      'Based on loaded turns. Paged or truncated history can omit changes.'
    )
  })

  return rows
}
export function toolLabels(title: string, t: (cn: string, en: string) => string) {
  return {
    home: title,
    command: t('命令详情', 'Command details'),
    files: t('项目文件', 'Project files'),
    preview: t('文件预览', 'Preview'),
    changes: t('按回合查看变更', 'Changes by turn'),
    patch: t('文件变更', 'File changes'),
    fork: t('分支会话', 'Fork chat'),
    sideChats: t('侧聊记录', 'Side chats'),
    confirm: t('确认分叉', 'Confirm fork'),
    tasks: t('子代理与后台命令', 'Agents and commands'),
    worker: t('子代理近况', 'Recent agent replies'),
    usage: t('Token 使用详情', 'Token usage')
  }
}
export function fileAccessNotice(zh: boolean) {
  return zh
    ? '无法访问。请检查项目归属、文件类型、大小或官方连接。'
    : 'Unavailable. Check project, file type, size or Desktop connection.'
}
export function previewCodexHref(href: string, preview: (path: string, line: number) => void) {
  const route = routeNativeChatHref(href)
  if (route.kind === 'file') {
    preview(route.pathText, route.line ?? 1)
  } else {
    preview(href, 1)
  }
}
