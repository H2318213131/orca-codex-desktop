import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../../src/shared/clipboard/clipboard-image'
import { detectImageFileSignature } from '../../../../src/shared/file-content/image-file-signature'
import { mobileImageMimeType } from '../../files/preview/mobile-artifact-kind'
import {
  downloadMobileFileMedia,
  MobileMediaTooLargeError
} from '../../files/media/mobile-file-media-download'
import { translate } from '../../i18n/mobile-i18n'
import type { NativeVerbs } from '../../mobile-web-shell/bridge/native-capabilities/use-native-verbs'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { queueImageAction } from '../image-actions/image-actions-contract'
import { FileShareRefusedError, type FileSharer } from './file-sharer-contract'

export function shareWorkspaceImage(
  verbs: NativeVerbs,
  client: RpcClient,
  file: Parameters<FileSharer['share']>[0],
  signal: AbortSignal
) {
  return queueImageAction(async () => {
    let byteLength = 0
    const mime = mobileImageMimeType(file.relativePath)
    if (!mime) {
      throw new Error('Missing image type')
    }
    try {
      await downloadMobileFileMedia(
        client,
        file,
        {
          async append(bytes, base64) {
            if (
              !base64 ||
              (byteLength === 0 && detectImageFileSignature(bytes)?.mimeType !== mime)
            ) {
              throw new Error('Invalid image')
            }
            await verbs.stageImage(byteLength, base64)
            byteLength += bytes.length
          },
          finish: () => file.relativePath,
          dispose: () => {}
        },
        signal,
        () => {},
        { maxBytes: CLIPBOARD_IMAGE_MAX_SOURCE_BYTES }
      )
    } catch (error) {
      if (error instanceof MobileMediaTooLargeError) {
        throw new FileShareRefusedError(
          translate('chat.nativeChatImageViewer.imageTooLarge', 'This image is too large')
        )
      }
      throw error
    }
    if (!signal.aborted) {
      await verbs.runImageAction({
        operation: 'share',
        source: { kind: 'staged', mime, byteLength }
      })
    }
  })
}
