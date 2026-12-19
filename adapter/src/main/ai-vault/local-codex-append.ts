import { localLogFileIdentity } from './transcripts/local-log-tail-reader'
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { regular } from './local-codex-files'

export type Position = { offset: number; ordinal: number }
export type Checkpoint = Position & { path: string; identity: string; anchor: string; size: number }

export async function checkpoint(
  path: string,
  position: Position
): Promise<Checkpoint | undefined> {
  if (path.endsWith('.zst') || !position.offset) {
    return
  }
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    if (info.size < position.offset) {
      return
    }
    const hash = createHash('sha256')
    const length = Math.min(position.offset, 4096)
    for (const start of new Set([0, position.offset - length])) {
      const bytes = Buffer.alloc(length)
      if ((await handle.read(bytes, 0, length, start)).bytesRead !== length) {
        return
      }
      hash.update(bytes)
    }
    return {
      path,
      offset: position.offset,
      ordinal: position.ordinal,
      size: info.size,
      identity: localLogFileIdentity(info),
      anchor: hash.digest('hex')
    }
  } finally {
    await handle.close()
  }
}

export async function canAppend(path: string, previous: Checkpoint, files: Map<string, string>) {
  if (previous.path !== path) {
    return false
  }
  for (const [parent, revision] of files) {
    if (parent !== path && (await regular(parent).catch(() => null))?.revision !== revision) {
      return false
    }
  }
  const now = await checkpoint(path, previous)
  return (
    !!now &&
    now.size > previous.size &&
    now.identity === previous.identity &&
    now.anchor === previous.anchor
  )
}
