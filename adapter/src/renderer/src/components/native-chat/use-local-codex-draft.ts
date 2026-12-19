import { useEffect, type Dispatch, type SetStateAction, type RefObject } from 'react'
import {
  draftModels,
  draftSelection,
  startDraftChat
} from '../../../../shared/ai-vault/local-codex-draft'
import type {
  LocalCodexDraftTarget,
  LocalCodexPage,
  LocalCodexHistoryApi
} from '../../../../shared/ai-vault/contracts/local-codex-history'
import { useLocalCodexSelection } from './local-codex-selection'
export function useLocalCodexDraft(
  draft: LocalCodexDraftTarget | undefined,
  api: LocalCodexHistoryApi,
  page: LocalCodexPage | undefined,
  setPage: Dispatch<SetStateAction<LocalCodexPage | undefined>>,
  mounted: RefObject<boolean>
) {
  const selection = useLocalCodexSelection()
  const manage = api.manage
  useEffect(() => {
    if (!draft || !manage) {
      return
    }
    let current = true
    void draftModels(draft, manage)
      .then((models) => {
        if (current) {
          setPage((old) => (old ? { ...old, presentation: { models } } : old))
        }
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [draft, manage, setPage])
  if (!draft) {
    return api
  }
  const send: NonNullable<LocalCodexHistoryApi['send']> = async (
    _,
    request,
    text,
    _action,
    images
  ) => {
    if (!manage || !selection) {
      return 'unavailable'
    }
    return startDraftChat(
      draft,
      manage,
      page?.presentation,
      (row) => {
        if (mounted.current) {
          selection.open(row)
        }
      },
      request,
      text,
      images ?? []
    )
  }
  const setModel: NonNullable<LocalCodexHistoryApi['setModel']> = async (change) =>
    draftSelection(page, change)
  return { send, setModel }
}
