import { useEffect, useRef, useState } from 'react'
import { observeHistory } from '../../../src/shared/ai-vault/local-codex-observer'
import { ListRow } from '../components/list/ListGroup'
import { useMobileUiLocale } from '../i18n/use-mobile-translation'
import {
  editMobileNativeChatDraft,
  useMobileNativeChatDraft
} from '../session/native-chat/composer/drafts/mobile-native-chat-draft-store'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop } from './mobile-local-codex'

export function MobileLocalCodexSuggestion({
  client,
  id,
  turnId,
  scope
}: {
  client: RpcClient
  id: string
  turnId: string
  scope: string
}) {
  const empty = useMobileNativeChatDraft(scope) === ''
  const zh = useMobileUiLocale().startsWith('zh')
  const [hint, setHint] = useState('')
  const [checking, setChecking] = useState(false)
  const generation = useRef(0)
  useEffect(() => {
    setHint('')
    if (!empty) {
      return
    }
    const stop = observeHistory(3500, async (current) => {
      if (globalThis.document?.hidden) {
        return
      }
      const result = await manageDesktop(client, { kind: 'suggestion', id, turnId }).catch(
        () => null
      )
      if (current()) {
        setHint(result?.status === 'ok' ? (result.text ?? '') : '')
      }
    })
    return () => {
      generation.current++
      stop()
    }
  }, [client, id, turnId, empty])
  if (!empty || !hint) {
    return null
  }
  async function accept() {
    const version = generation.current
    setChecking(true)
    const latest = await manageDesktop(client, { kind: 'suggestion', id, turnId }).catch(() => null)
    setChecking(false)
    if (version !== generation.current) {
      return
    }
    if (latest?.status !== 'ok' || latest.text !== hint) {
      setHint(latest?.text ?? '')
      return
    }
    editMobileNativeChatDraft(scope, (old) => old || hint)
  }
  return (
    <ListRow
      title={hint}
      wrapTitle
      titleLines={3}
      subtitle={zh ? '下一条建议 · 点击填入输入框' : 'Suggested follow-up · Tap to insert'}
      busy={checking}
      disabled={checking}
      onPress={() => void accept()}
    />
  )
}
