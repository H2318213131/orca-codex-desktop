import { lstat, open, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { hasMobileClipboardImagePath } from '../../clipboard/mobile-clipboard-image-provenance'
import { detectImageFileSignature } from '../../../../../shared/file-content/image-file-signature'
import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../../../shared/clipboard/clipboard-image'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../../../../shared/agent-session/agent-session-attachments'

export async function mobileCodexImages(owner: string | undefined, paths: string[]) {
  if (paths.length > AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT) {
    throw new Error('Too many images')
  }
  let remaining = CLIPBOARD_IMAGE_MAX_SOURCE_BYTES
  const images: string[] = []
  for (const path of paths) {
    if (!hasMobileClipboardImagePath(owner, path)) {
      throw new Error('Upload unavailable')
    }
    const stat = await lstat(path)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > remaining ||
      resolve(await realpath(path)) !== resolve(path)
    ) {
      throw new Error('Invalid upload')
    }
    const file = await open(path, 'r')
    try {
      const actual = await file.stat()
      if (actual.dev !== stat.dev || actual.ino !== stat.ino || actual.size !== stat.size) {
        throw new Error('Upload changed')
      }
      const data = await file.readFile()
      const signature = detectImageFileSignature(data)
      if (!signature || data.length !== stat.size) {
        throw new Error('Invalid image')
      }
      remaining -= data.length
      images.push(`data:${signature.mimeType};base64,${data.toString('base64')}`)
    } finally {
      await file.close()
    }
  }
  return images
}
