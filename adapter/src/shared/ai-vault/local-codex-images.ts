import { CLIPBOARD_IMAGE_MAX_BASE64_CHARS } from '../clipboard/clipboard-image'
export const originalImageKey = /^orca-codex-image:[a-f0-9]{64}$/
export type OriginalChunk = { mime: string; data: string; total: number }
export async function readOriginalImage(
  key: string,
  read: (offset: number) => Promise<OriginalChunk>,
  signal: AbortSignal
) {
  if (!originalImageKey.test(key)) {
    return null
  }
  const parts: string[] = []
  let offset = 0,
    total = 0,
    mime = ''
  do {
    signal.throwIfAborted()
    const part = await read(offset)
    if (!offset) {
      total = part.total
      mime = part.mime
    }
    if (
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      total > CLIPBOARD_IMAGE_MAX_BASE64_CHARS ||
      part.total !== total ||
      mime !== part.mime ||
      !/^image\/(png|jpeg|gif|webp)$/.test(mime) ||
      !part.data.length ||
      offset + part.data.length > total
    ) {
      return null
    }
    parts.push(part.data)
    offset += part.data.length
  } while (offset < total)
  signal.throwIfAborted()
  return `data:${mime};base64,${parts.join('')}`
}
