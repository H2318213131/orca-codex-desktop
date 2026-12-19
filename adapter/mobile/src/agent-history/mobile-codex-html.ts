import { codexActivePane } from '../../../src/shared/ai-vault/local-codex-active'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { downloadMobileFileMedia } from '../files/media/mobile-file-media-download'

// Keep generated reports in memory and render only a complete, unchanged file.
export function readMobileCodexHtml(
  client: MobileFilePreviewRpcSender,
  id: string,
  relativePath: string,
  signal: AbortSignal
) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const parts: string[] = []
  return downloadMobileFileMedia(
    client,
    { worktreeId: codexActivePane(id), relativePath },
    {
      append(bytes) {
        parts.push(decoder.decode(bytes, { stream: true }))
      },
      finish() {
        parts.push(decoder.decode())
        const html = parts.join('')
        if (html.includes('\0')) {
          throw new Error('binary_file')
        }
        return html
      },
      dispose() {
        parts.length = 0
      }
    },
    signal,
    () => {},
    { maxBytes: 8 * 1024 * 1024 }
  )
}
