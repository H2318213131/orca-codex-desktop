import { it, expect } from 'vitest'
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectFiles, projectFileBytes, projectDownload } from './local-codex-project-files'
import {
  projectDocumentLink,
  readProjectDocument
} from '../../shared/ai-vault/local-codex-document'

it('keeps paired project previews inside ordinary source files even for aliases and untrusted search hits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-project-files-'))
  try {
    const root = join(dir, 'project')
    await mkdir(root)
    await writeFile(join(root, 'open.ts'), 'export const value = 1')
    await writeFile(join(dir, 'outside.md'), 'outside')
    await writeFile(join(root, 'private.md'), 'password = "synthetic-test-value"')
    await writeFile(join(root, 'config.json'), '{"accessToken":"hidden-test-value"}')
    await writeFile(join(root, 'fake.png'), 'not an image')
    await writeFile(join(root, '.env.txt'), 'hidden')
    await link(join(dir, 'outside.md'), join(root, 'alias.md'))
    await symlink(dir, join(root, 'outside'), process.platform === 'win32' ? 'junction' : 'dir')
    const call = async () => ({
      paths: ['open.ts', '../outside.md', 'outside/outside.md', 'alias.md', '.env.txt']
    })
    const read = (path: string) =>
      projectFiles(root, { kind: 'preview', id: 'fixture', path }, call)
    expect((await read('open.ts')).text).toBe('export const value = 1')
    if (process.platform === 'win32') {
      const driveLink = (file: string) => `/${join(root, file).replaceAll('\\', '/')}`
      expect((await read(driveLink('open.ts'))).path).toBe('open.ts')
      await expect(read(driveLink('../outside.md'))).rejects.toThrow()
      await expect(read(driveLink('outside/outside.md'))).rejects.toThrow()
    }
    const original = Buffer.from('\uFEFF项目\r\n')
    await writeFile(join(root, 'sample.md'), original)
    expect((await projectFileBytes(root, 'sample.md')).data).toEqual(original)
    await expect(read('fake.png')).rejects.toThrow()
    for (const path of [
      '../outside.md',
      'outside/outside.md',
      'alias.md',
      'config.json',
      '.env.txt',
      'private.md'
    ]) {
      await expect(read(path)).rejects.toThrow()
      await expect(projectFileBytes(root, path)).rejects.toThrow()
      await expect(projectDownload(root, path, { offset: 0, length: 1 })).rejects.toThrow()
    }
    expect(
      (await projectFiles(root, { kind: 'files', id: 'fixture', path: '', query: 'test' }, call))
        .files
    ).toEqual([{ name: 'open.ts', path: 'open.ts', folder: false }])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('downloads non-previewable project files byte-for-byte and revokes access on replacement', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-download-'))
  try {
    const path = '结果.zip'
    const original = Buffer.alloc(8 * 1024 * 1024 + 7, 0xff)
    original.write('PK\x03\x04')
    original.write('end', original.length - 3)
    await writeFile(join(root, path), original)
    await writeFile(join(root, 'client.p12'), 'fixture')
    const action = { kind: 'files' as const, id: 'fixture', path: '', query: '' }
    const call = async () => ({})
    expect((await projectFiles(root, action, call, true)).files).toEqual([
      { name: path, path, folder: false }
    ])
    expect((await projectFiles(root, action, call)).files).toEqual([])
    await expect(
      projectFiles(root, { kind: 'preview', id: 'fixture', path }, call, true)
    ).rejects.toThrow()
    await expect(projectDownload(root, 'client.p12')).rejects.toThrow()
    const { stat } = await projectDownload(root, path)
    expect(stat.size).toBe(original.length)
    const parts: Buffer[] = []
    const length = 384 * 1024
    for (let offset = 0; offset < stat.size; offset += length) {
      const { chunk } = await projectDownload(root, path, { offset, length })
      if (!chunk) {
        throw new Error('missing chunk')
      }
      parts.push(Buffer.from(chunk.contentBase64, 'base64'))
      expect(chunk.eof).toBe(offset + chunk.bytesRead === original.length)
    }
    expect(Buffer.concat(parts).equals(original)).toBe(true)
    original.write('password = "synthetic-test-value"', 512 * 1024 - 4)
    await writeFile(join(root, path), original)
    await expect(projectDownload(root, path, { offset: 0, length })).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('assembles a large document on Unicode boundaries and rejects a version change between slices', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-chunk-'))
  try {
    const file = join(root, 'notes.md')
    const original = `${'a'.repeat(262143)}😀\n中文`
    await writeFile(file, original)
    const read = async (change: boolean) =>
      readProjectDocument(
        async (action) => {
          if (action.kind !== 'preview') {
            throw new Error('unexpected operation')
          }
          if (change && action.offset) {
            await writeFile(file, `${original}!`)
          }
          return projectFiles(root, action, async () => ({}))
        },
        'fixture',
        'notes.md',
        () => true
      )
    expect((await read(false)).text).toBe(original)
    expect((await read(true)).status).toBe('stale')
    expect(projectDocumentLink('guide/note.md', '../src/code.ts#L7')).toEqual({
      path: 'src/code.ts',
      line: 7
    })
    expect(projectDocumentLink('guide/note.md', '../../private.txt')).toBeNull()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
