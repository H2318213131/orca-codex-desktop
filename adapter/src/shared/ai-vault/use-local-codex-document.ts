import { useCallback, useMemo, useRef, useEffect } from 'react'
import type { Manage } from './contracts/local-codex-actions'
import {
  documentKind,
  projectDocumentImage,
  projectDocumentLink,
  renderDocumentText
} from './local-codex-document'

export function useLocalCodexDocument(
  id: string,
  manage: Manage,
  path: string,
  text: string | undefined,
  open: (path: string, line: number) => void
) {
  const kind = documentKind(path)
  const rendered = useMemo(
    () => (text === undefined ? null : renderDocumentText(path, text)),
    [path, text]
  )
  const api = useRef(manage)
  useEffect(() => {
    api.current = manage
  }, [manage])
  const image = useCallback(
    (href: string) => projectDocumentImage(api.current, id, path, href),
    [id, path]
  )
  const follow = (href: string) => {
    const link = projectDocumentLink(path, href)
    if (link) {
      open(link.path, link.line)
    }
  }
  return { kind, rendered, image, follow }
}
