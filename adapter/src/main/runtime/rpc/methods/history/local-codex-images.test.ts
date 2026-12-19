import { it, expect } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { recordMobileClipboardImagePath } from '../../clipboard/mobile-clipboard-image-provenance'
import { mobileCodexImages } from './local-codex-images'
it('accepts only images uploaded by this mobile client and rejects changed non-image files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-mobile-image-'))
  try {
    const path = join(root, 'sample.png')
    const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
    await writeFile(path, bytes)
    await expect(mobileCodexImages('phone', [path])).rejects.toThrow()
    recordMobileClipboardImagePath('phone', path)
    await expect(mobileCodexImages('other', [path])).rejects.toThrow()
    expect(await mobileCodexImages('phone', [path])).toEqual([
      `data:image/png;base64,${bytes.toString('base64')}`
    ])
    await writeFile(path, 'plain text')
    await expect(mobileCodexImages('phone', [path])).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
