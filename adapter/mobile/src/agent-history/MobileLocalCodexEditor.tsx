import { MobileCodexIdle } from './MobileCodexIdle'
import type { RefObject } from 'react'
import type { HostInstance } from 'react-native'
import { PullDownMenu } from '../components/nav-bar/PullDownMenu'
import { useState } from 'react'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextInputSheetContent } from '../components/sheets/TextInputModal'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import {
  actionError,
  editorLabel,
  editorDescription,
  type Editor,
  type Manage
} from '../../../src/shared/ai-vault/contracts/local-codex-actions'
export function MobileLocalCodexEditor({
  initial,
  manage,
  close,
  zh,
  notify
}: {
  initial: Editor
  manage: Manage
  close: () => void
  zh: boolean
  notify: (text: string) => void
}) {
  const [value, setValue] = useState(
    initial.kind === 'rename' ? initial.title : initial.kind === 'delete' ? '' : initial.text
  )
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const title = editorLabel(initial.kind, zh)
  async function save(text: string) {
    if (busy) {
      return
    }
    setBusy(true)
    const action =
      initial.kind === 'rename'
        ? { ...initial, title: text }
        : initial.kind === 'edit' || initial.kind === 'rewind'
          ? { ...initial, text }
          : initial
    const result = await manage(action).catch(() => ({ status: 'unknown' as const }))
    setBusy(false)
    if (initial.kind === 'rewind' && result.status === 'unknown') {
      setUncertain(true)
    }
    if (result.status === 'ok') {
      close()
      return
    }
    const message = actionError(result.status, zh)
    if (initial.kind === 'delete') {
      notify(message)
    } else {
      setError(message)
    }
  }
  if (initial.kind === 'delete') {
    return (
      <ActionSheetModal
        visible
        title={title}
        actions={[
          { label: zh ? '删除' : 'Delete', destructive: true, onPress: () => void save('') }
        ]}
        onClose={close}
      />
    )
  }
  const cancel = () => {
    if (!busy) {
      close()
    }
  }
  return (
    <BottomDrawer visible onClose={cancel}>
      <TextInputSheetContent
        title={initial.kind === 'rewind' ? (zh ? '回退会话' : 'Rewind') : title}
        message={editorDescription(initial.kind, zh)}
        submitLabel={initial.kind === 'rewind' ? (zh ? '重发' : 'Resend') : undefined}
        value={value}
        onChangeText={setValue}
        multiline={initial.kind !== 'rename'}
        submitBlocked={
          uncertain || !value.trim() || (initial.kind === 'rename' && value.trim().length > 60)
        }
        busy={busy}
        error={error}
        onCancel={cancel}
        onSubmit={(text) => void save(text)}
      />
    </BottomDrawer>
  )
}
export function MobileCodexSettings({
  id,
  manage,
  anchorRef,
  fork,
  sideChats,
  changes,
  usage,
  tasks,
  history,
  inputs,
  menu,
  zh,
  queue,
  compactLabel,
  compact,
  changeDefault,
  close,
  rename,
  model
}: {
  id: string
  manage: Manage
  anchorRef: RefObject<HostInstance | null>
  fork?: () => void
  sideChats: () => void
  changes: () => void
  usage: () => void
  tasks: () => void
  history: () => void
  inputs: () => void
  menu: boolean
  zh: boolean
  queue: boolean
  compactLabel: string
  compact: () => void
  changeDefault: (value: boolean) => void
  close: () => void
  rename: () => void
  model: () => void
}) {
  const [idle, setIdle] = useState(false)
  return (
    <>
      {idle && (
        <MobileCodexIdle key={id} id={id} manage={manage} zh={zh} close={() => setIdle(false)} />
      )}
      <PullDownMenu
        visible={menu}
        anchorRef={anchorRef}
        groups={[
          [
            {
              label: zh ? '重命名会话' : 'Rename chat',
              closeBeforePress: true,
              onPress: rename
            },
            ...(fork
              ? [
                  {
                    label: zh ? '分支会话' : 'Fork chat',
                    closeBeforePress: true,
                    onPress: () => {
                      fork()
                    }
                  },
                  {
                    label: zh ? '侧聊记录' : 'Side chats',
                    closeBeforePress: true,
                    onPress: sideChats
                  }
                ]
              : []),
            { label: compactLabel, onPress: () => void compact() },
            {
              label: zh ? '空闲自动压缩' : 'Auto-compact when idle',
              closeBeforePress: true,
              onPress: () => setIdle(true)
            },
            {
              label: zh ? '切换模型' : 'Change model',
              onPress: model
            },
            {
              label: zh ? '排队到下一轮' : 'Queue for next turn',
              checked: queue,
              onPress: () => void changeDefault(true)
            },
            {
              label: zh ? '引导当前回合' : 'Steer current turn',
              checked: !queue,
              onPress: () => void changeDefault(false)
            }
          ],
          [
            { label: zh ? '会话历史' : 'Agent history', closeBeforePress: true, onPress: history },
            { label: zh ? '我的输入' : 'My messages', closeBeforePress: true, onPress: inputs },
            {
              label: zh ? '按回合查看变更' : 'Changes by turn',
              closeBeforePress: true,
              onPress: changes
            },
            {
              label: zh ? '子代理与后台命令' : 'Agents and commands',
              closeBeforePress: true,
              onPress: tasks
            },
            { label: zh ? 'Token 使用详情' : 'Token usage', closeBeforePress: true, onPress: usage }
          ]
        ]}
        onClose={close}
      />
    </>
  )
}
