import type { Dispatch, SetStateAction } from 'react'
import type { LocalCodexPage } from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { observeCodexPage, mergeCodexPage } from '../../../src/shared/ai-vault/local-codex-observer'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop, readTranscript } from './mobile-local-codex'
export function observeMobileChat(
  client: RpcClient,
  id: string,
  paging: () => boolean,
  setPage: Dispatch<SetStateAction<LocalCodexPage | undefined>>,
  setFailed: (failed: boolean) => void,
  setOlderFailed: (failed: boolean) => void
) {
  return observeCodexPage(2500, {
    watch: (version) => manageDesktop(client, { kind: 'watch', id, version }),
    onStreams: (streams) => setPage((old) => (old ? { ...old, streams } : old)),
    paging,
    readOlder: async (cursor) => {
      const { page } = await readTranscript(client, id, { cursor })
      if (!page) {
        throw new Error('History unavailable')
      }
      return page
    },
    read: (revision) => readTranscript(client, id, revision ? { revision } : undefined),
    apply: ({ page: next, activity }) => {
      if (next) {
        setPage((previous) => mergeCodexPage(previous, next))
        setOlderFailed(false)
      } else if (activity) {
        setPage((previous) => (previous ? { ...previous, activity } : previous))
      }
      setFailed(false)
    },
    clear: () => {
      setPage(undefined)
      setFailed(true)
    }
  })
}
export function mobileModelNotice(
  canSend: boolean,
  zh: boolean,
  presentation: LocalCodexPage['presentation'],
  settable?: boolean
) {
  return !canSend
    ? zh
      ? '这台手机没有修改当前会话的权限。'
      : 'This phone cannot change this chat.'
    : presentation?.modelStatus === 'restricted'
      ? zh
        ? '当前账号无法核验此会话，只能查看模型。'
        : 'Desktop cannot verify this chat for the current account.'
      : presentation?.modelStatus === 'empty'
        ? zh
          ? 'Codex Desktop 暂未提供可选模型，正在重试。'
          : 'Desktop returned no models. Retrying…'
        : !presentation?.models?.length
          ? zh
            ? '暂时读不到模型列表，正在重试。请确认电脑上的 Codex Desktop 已打开。'
            : 'Retrying the model list. Keep Codex Desktop open.'
          : !settable
            ? zh
              ? '当前会话只有一个可用模型。'
              : 'Only one model is available for this chat.'
            : undefined
}
