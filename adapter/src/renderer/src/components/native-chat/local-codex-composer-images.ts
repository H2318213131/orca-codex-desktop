import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { readRuntimeFileBytes, bytesToBase64 } from '@/runtime/files/reads/runtime-paged-file-read'
import { detectImageFileSignature } from '../../../../shared/file-content/image-file-signature'
import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../../shared/clipboard/clipboard-image'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../../../shared/agent-session/agent-session-attachments'
import type { NativeChatComposerImageAttachment } from './attachments/chips/native-chat-image-attachment'
export async function readImages(
  attachments: readonly NativeChatComposerImageAttachment[],
  zh: boolean
) {
  const invalid = () =>
    new Error(
      zh
        ? '无法读取图片，请检查格式、数量和大小后重新添加。'
        : 'Cannot read images. Check the format, count and size, then attach again.'
    )
  if (attachments.length > AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT) {
    throw invalid()
  }
  let remaining = CLIPBOARD_IMAGE_MAX_SOURCE_BYTES
  const images: string[] = []
  for (const attachment of attachments) {
    if (attachment.pending || attachment.connectionId || !attachment.path) {
      throw invalid()
    }
    const read = await readRuntimeFileBytes(
      { target: { kind: 'local' }, filePath: attachment.path, access: userNamedFileAccess() },
      remaining
    )
    if (read.kind !== 'ok') {
      throw invalid()
    }
    const signature = detectImageFileSignature(read.bytes)
    if (!signature) {
      throw invalid()
    }
    remaining -= read.bytes.length
    images.push(`data:${signature.mimeType};base64,${bytesToBase64(read.bytes)}`)
  }
  return images
}
