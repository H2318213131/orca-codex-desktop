import { useDetailRead, type Screen } from './use-local-codex-detail-read'
import {
  changedRows,
  fileAccessNotice,
  previewCodexHref,
  loadedTurns,
  usageRows,
  toolLabels
} from './local-codex-tool-rows'
import { useMemo, useState } from 'react'
import type { LocalCodexPage } from './contracts/local-codex-history'
import { changePin, pinLabel, type Manage } from './contracts/local-codex-actions'
import { nativeChatTurnDiffEditFile } from '../native-chat/tools/native-chat-turn-diffs'
import type { NativeChatEditFile } from '../native-chat/tools/native-chat-edit-model'

import type { ForkTools } from './use-local-codex-fork'
type Row = {
  key?: string
  label: string
  note?: string
  press?: () => void
  pin?: { label: string; pinned: boolean; press: () => void }
}
export function useLocalCodexTools({
  initialSection,
  page,
  id,
  zh,
  manage,
  insert,
  openFiles,
  openProjectFile,
  fork
}: {
  initialSection?: 'changes' | 'sideChats'
  fork?: ForkTools | null
  page?: LocalCodexPage
  id: string
  zh: boolean
  manage?: Manage
  insert: (text: string) => void
  openFiles?: (() => void) | null
  openProjectFile?: (path: string, line: number) => void
}) {
  const [stack, setStack] = useState<Screen[]>(() =>
    initialSection ? [{ kind: initialSection }] : []
  )
  const choice = fork?.choice
  const [pinState, setPinState] = useState<{ screen: Screen; error?: string }>()
  const current = choice ? { kind: 'fork' as const } : stack.at(-1)
  const go = (screen: Screen) => {
    setStack((old) => [...old, screen])
  }
  const close = () => {
    choice?.choose(null)
    setStack([])
  }
  const back = () => {
    setStack((old) => old.slice(0, -1))
  }
  const allowed = !!page && !!manage
  if (!allowed && stack.length) {
    setStack([])
  }
  const { value, requesting } = useDetailRead(id, current, allowed ? manage : undefined)
  const t = (cn: string, en: string) => (zh ? cn : en)
  const title = t('会话工具', 'Chat tools')
  const labels = toolLabels(title, t)
  const rows: Row[] = []
  const patches: { key: string; file: NativeChatEditFile }[] = []
  let text: string | undefined
  let search: ((query: string) => void) | undefined
  let query = ''
  const preview = (path: string, line = 1) => {
    if (openFiles === null) {
      return
    }
    if (openProjectFile) {
      close()
      openProjectFile(path, line)
    } else {
      go({ kind: 'preview', path, line })
    }
  }
  const kind = current?.kind
  const history = useMemo(
    () => (kind === 'changes' ? loadedTurns(page?.messages ?? [], kind === 'changes') : undefined),
    [kind, page?.messages]
  )
  const details = page?.presentation?.details
  if (current?.kind === 'home') {
    if (openFiles !== null) {
      rows.push({
        label: labels.files,
        press: openFiles ?? (() => go({ kind: 'files', path: '', query: '' }))
      })
    }
    if (fork) {
      rows.push(
        {
          label: labels.fork,
          press: () => {
            close()
            fork.forkLatest()
          }
        },
        { label: labels.sideChats, press: () => go({ kind: 'sideChats' }) }
      )
    }
    for (const kind of ['changes', 'tasks', 'usage'] as const) {
      rows.push({ label: labels[kind], press: () => go({ kind }) })
    }
  } else if (choice) {
    rows.push(
      {
        label: t('复用当前工作树', 'Use this worktree'),
        note: t('两个会话共享同一份文件', 'Both chats share the same files'),
        press: () => choice.choose(false)
      },
      {
        label: t('创建新工作树', 'Create a new worktree'),
        note: t(
          '由 Codex Desktop 创建独立工作目录',
          'Codex Desktop creates a separate working directory'
        ),
        press: () => choice.choose(true)
      }
    )
  } else if (current?.kind === 'sideChats' && fork) {
    for (const [index, chat] of (value?.sideChats ?? []).entries()) {
      const label = chat.title || t('侧聊 ', 'Side chat ') + (index + 1)
      rows.push({
        key: chat.id,
        label,
        pin:
          manage && chat.pinned !== undefined
            ? {
                label: pinLabel(chat.pinned, zh),
                pinned: chat.pinned,
                press: async () => {
                  setPinState({ screen: current })
                  const error = await changePin(manage, chat, zh)
                  if (error) {
                    setPinState({ screen: current, error })
                  } else {
                    setStack((old) =>
                      old.at(-1) === current ? [...old.slice(0, -1), { kind: 'sideChats' }] : old
                    )
                  }
                }
              }
            : undefined,
        press: () => {
          close()
          fork.openSide(chat.id, label)
        }
      })
    }
    if (value?.status === 'ok' && !rows.length) {
      rows.push({ label: t('暂无已保存的侧聊', 'No saved side chats') })
    }
  } else if (current?.kind === 'usage') {
    rows.push(...usageRows(page, t))
  } else if (current?.kind === 'tasks') {
    const tasks = new Map(
      [...(details?.tasks ?? []), ...(value?.tasks ?? [])].map((task) => [task.id, task])
    )
    for (const task of tasks.values()) {
      rows.push({
        key: task.id,
        label: task.name,
        note: `${task.kind === 'agent' ? t('子代理', 'Agent') : t('运行命令', 'Command')} · ${
          task.status
        }`,
        press:
          task.kind === 'agent'
            ? () => go({ kind: 'worker', childId: task.id })
            : () => go({ kind: 'command', id: task.id, name: task.name })
      })
    }
    rows.push({
      label: t(
        '仅显示可核验的子代理和已载入的运行中命令。点击子代理查看最近回复。',
        'Loaded agents and running commands only. Agent states are last reported.'
      )
    })
  } else if (current?.kind === 'command') {
    const row = page?.messages.find((m) => m.id === current.id)
    const output = row?.blocks
      .flatMap((b) => (b.type === 'tool-result' ? [b.output] : []))
      .join('\n')
    text = [
      current.name,
      output || t('当前已载入记录暂无输出', 'No output in loaded history')
    ].join('\n\n')
  } else if (current?.kind === 'worker') {
    text = value?.lines?.join('\n\n')
    if (value?.more) {
      rows.push({ label: t('仅显示最近记录', 'Recent entries only') })
    }
  } else if (current?.kind === 'files') {
    query = current.query
    search = (q) => setStack((old) => [...old.slice(0, -1), { ...current, query: q }])
    rows.push({ label: current.path || t('项目根目录', 'Project root') })
    for (const file of value?.files ?? []) {
      rows.push({
        key: `path:${file.path}`,
        label: (file.folder ? '▸ ' : '') + (query ? file.path : file.name),
        press: () =>
          file.folder ? go({ kind: 'files', path: file.path, query: '' }) : preview(file.path)
      })
    }
    if (value?.more) {
      rows.push({
        label: t('仅展示部分结果，请缩小搜索范围', 'Showing some results. Narrow your search.')
      })
    }
  } else if (current?.kind === 'preview' && value?.path) {
    const path = value.path
    const lines = (value.text ?? '').split(/\r?\n/)
    const start = Math.max(0, Math.min(lines.length - 1, current.line - 1))
    const show = (line: number) => setStack((old) => [...old.slice(0, -1), { ...current, line }])
    rows.push({
      label: path,
      note: t('引用路径到输入框', 'Insert path in draft'),
      press: () => {
        insert(
          `@${path.includes(' ') ? JSON.stringify(path) : path}${start ? `#L${start + 1}` : ''} `
        )
        close()
      }
    })
    if (start) {
      rows.push({
        label: t('向前 200 行', 'Previous 200 lines'),
        press: () => show(Math.max(1, start - 199))
      })
    }
    if (start + 200 < lines.length) {
      rows.push({ label: t('向后 200 行', 'Next 200 lines'), press: () => show(start + 201) })
    }
    text = lines
      .slice(start, start + 200)
      .map((line, i) => `${start + i + 1}  ${line}`)
      .join('\n')
  } else if (current?.kind === 'changes' && history) {
    rows.push(...changedRows(history, t, (file) => go({ kind: 'patch', file })))
  } else if (current?.kind === 'patch') {
    const file = current.file
    for (const edit of file.edits) {
      const patch = nativeChatTurnDiffEditFile(edit)
      if (patch) {
        patches.push({
          key: `${edit.target.messageId}:${edit.target.editKey}:${edit.fileIndex}`,
          file: patch
        })
      }
    }
    const patch = patches.at(-1)?.file
    const line = patch?.lineNumbersKnown
      ? patch.lines.find((l) => l.kind === 'add')?.newLineNumber
      : null
    if (!file.deleted && openFiles !== null) {
      rows.push({
        label: t('打开当前项目文件', 'Open current project file'),
        note: file.path,
        press: () => preview(file.path, line ?? 1)
      })
    }
    if (file.truncated) {
      rows.push({ label: t('部分变更已截断', 'Some changes were truncated') })
    }
  }
  return {
    home: current?.kind === 'home',
    choosing: !!choice,
    visible: allowed && !!current,
    title: current ? labels[current.kind] : title,
    open: () => go({ kind: 'home' }),
    openSection: (kind: 'usage' | 'changes' | 'tasks' | 'sideChats') => go({ kind }),
    preview: (href: string) => previewCodexHref(href, preview),
    close,
    back: choice ? close : stack.length > 1 ? back : undefined,
    rows,
    patches,
    text,
    query,
    search,
    busy:
      (!!requesting && !value) || (!!pinState && pinState.screen === current && !pinState.error),
    error:
      pinState && pinState.screen === current && pinState.error
        ? pinState.error
        : value && value.status !== 'ok'
          ? fileAccessNotice(zh)
          : ''
  }
}
export type LocalTools = ReturnType<typeof useLocalCodexTools>
