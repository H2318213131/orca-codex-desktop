import { useEffect, useRef, useState } from 'react'
import type {
  LocalCodexPage,
  LocalCodexDraftTarget
} from '../../../src/shared/ai-vault/contracts/local-codex-history'
import { draftModels, emptyDraft } from '../../../src/shared/ai-vault/local-codex-draft'
import { prependCodexPage } from '../../../src/shared/ai-vault/local-codex-observer'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { manageDesktop, readTranscript } from './mobile-local-codex'
import { observeMobileChat } from './mobile-codex-session'
export function useMobileCodexPage(client: RpcClient, id: string, draft?: LocalCodexDraftTarget) {
  const mounted = useRef(false)
  const [page, setPage] = useState<LocalCodexPage | undefined>(() =>
    draft ? emptyDraft() : undefined
  )
  const [failed, setFailed] = useState(false)
  const [paging, setPaging] = useState(false)
  const [olderFailed, setOlderFailed] = useState(false)
  const loadingOlder = useRef(false)
  useEffect(() => {
    if (draft) {
      mounted.current = true
      void draftModels(draft, (action) => manageDesktop(client, action))
        .then((models) => {
          if (mounted.current) {
            setPage((old) => (old ? { ...old, presentation: { models } } : old))
          }
        })
        .catch(() => {})
      return () => {
        mounted.current = false
      }
    }
    return observeMobileChat(
      client,
      id,
      () => loadingOlder.current,
      setPage,
      setFailed,
      setOlderFailed
    )
  }, [client, id, draft])
  async function earlier() {
    const cursor = page?.older
    if (!cursor || loadingOlder.current) {
      return
    }
    loadingOlder.current = true
    setPaging(true)
    try {
      const { page: older } = await readTranscript(client, id, { cursor })
      if (!older || older.revision !== cursor.revision) {
        throw new Error('History changed')
      }
      setPage((previous) => prependCodexPage(previous, older, cursor.before))
      setOlderFailed(false)
    } catch {
      setOlderFailed(true)
    } finally {
      loadingOlder.current = false
      setPaging(false)
    }
  }
  return { mounted, page, setPage, failed, paging, olderFailed, earlier }
}
