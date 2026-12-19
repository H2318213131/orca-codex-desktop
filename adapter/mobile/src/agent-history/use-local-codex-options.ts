import { useMemo, useState } from 'react'
import { mobileModelNotice } from './mobile-codex-session'
import { draftSelection, type StartChat } from '../../../src/shared/ai-vault/local-codex-draft'
import {
  localCodexOptions,
  localModelChange,
  withModelSelection
} from '../../../src/shared/ai-vault/local-codex-presentation'
import type { LocalCodexPage } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { setDesktopModel } from './mobile-local-codex'
import type { SessionOptionsSurface } from '../../../src/shared/native-chat/input/native-chat-session-options'
export function useLocalCodexOptions({
  startChat,
  page,
  canSend,
  id,
  client,
  notify,
  zh,
  updatePage,
  modelRequest,
  newChat
}: {
  startChat?: StartChat
  page: LocalCodexPage
  canSend: boolean
  id: string
  client: RpcClient
  notify: (message: string) => void
  zh: boolean
  updatePage: React.Dispatch<React.SetStateAction<LocalCodexPage | undefined>>
  modelRequest: { id: string; sequence: number } | null
  newChat?: () => void
}) {
  const { presentation } = page
  const [pendingId, setPendingId] = useState<string | null>(null)
  const commands = useMemo(
    () =>
      startChat || !canSend
        ? ([] as const)
        : newChat
          ? (['clear', 'compact'] as const)
          : (['compact'] as const),
    [startChat, newChat, canSend]
  )
  const options = useMemo(
    () => ({
      conversationCommands: commands,
      optionPickerRequest: modelRequest,
      snapshot: localCodexOptions(
        canSend ? presentation : { ...presentation, models: undefined },
        zh ? '模型' : 'Model'
      ),
      pendingId,
      setOption: async (option: string, value: unknown) => {
        const change = localModelChange(id, presentation, option, value)
        if (!canSend || !change || pendingId) {
          return false
        }
        setPendingId(option)
        try {
          const selected = startChat
            ? draftSelection(page, change)
            : await setDesktopModel(client, change).catch(() => null)
          if (!selected) {
            notify(
              zh
                ? '未能确认切换，请核对最新设置后重试。'
                : 'Could not confirm the change. Check the latest settings and retry.'
            )
            return false
          }
          updatePage((old) =>
            old ? { ...old, presentation: withModelSelection(old.presentation, selected) } : old
          )
          notify(zh ? '已更新当前会话的下一轮设置' : 'Updated the next turn in this chat')
          return true
        } finally {
          setPendingId(null)
        }
      },
      invokeAction: async () => false,
      recordCommand: () => {}
    }),
    [
      startChat,
      page,
      canSend,
      presentation,
      pendingId,
      id,
      client,
      notify,
      zh,
      updatePage,
      modelRequest,
      commands
    ]
  )
  const modelNotice = mobileModelNotice(
    canSend,
    zh,
    presentation,
    options.snapshot.find((item) => item.id === 'model')?.settable
  )
  const optionSurface = useMemo<SessionOptionsSurface>(
    () => ({
      getSnapshot: () => options.snapshot,
      admits: (name, value) =>
        canSend && !pendingId && !!localModelChange(id, presentation, name, value),
      setOption: async (name, value) => {
        if (!(await options.setOption(name, value))) {
          throw new Error('Option unavailable')
        }
        return { snapshot: options.snapshot }
      },
      invokeAction: async () => ({ snapshot: options.snapshot }),
      subscribe: () => () => {}
    }),
    [options, canSend, pendingId, id, presentation]
  )
  return { options: { ...options, optionSurface }, modelNotice, commands, pendingId }
}
