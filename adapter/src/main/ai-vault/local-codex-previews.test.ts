import { runInNewContext } from 'node:vm'
import { invokeDesktop } from './local-codex-page'
import { readOriginalImage } from '../../shared/ai-vault/local-codex-images'
import { it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { historyWindows } from './local-codex-outline'
import { desktopCatalog } from './local-codex-catalog'
import { checkedThread, rememberDesktopSide, directory } from './local-codex-verified'
import type { Call } from './local-codex-connection'
import { desktopPreviews, imageProject, originalChunk } from './local-codex-previews'
import { projectPage } from './local-codex-native-page'

it('binds viewed worktree images to their live project and verified side chat', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-image-scope-'))
  const cwd = join(home, 'checkout'),
    root = join(home, 'project')
  await mkdir(join(home, 'sqlite'))
  await mkdir(join(root, 'tmp'), { recursive: true })
  await mkdir(cwd)
  const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
  try {
    const parent = randomUUID(),
      side = randomUUID()
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,'p',0,0,0)").run(
      parent,
      cwd
    )
    const path = join(root, 'tmp', 'page #14.png')
    const data64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
    await writeFile(path, Buffer.from(data64, 'base64'))
    await writeFile(join(home, 'outside.png'), 'outside')
    await writeFile(join(root, 'token.png'), 'private')
    let allowed = true
    let attached = parent
    const thread = { id: parent, cwd, status: { type: 'idle' } }
    const call: Call = async (method, params) => {
      if (method === 'projects') {
        return {
          status: 'ok',
          order: [],
          rows: allowed ? [{ id: 'p', name: 'demo', rootPaths: [root] }] : []
        }
      }
      if (method === 'thread/list') {
        return { data: [thread] }
      }
      if (method === 'thread/read') {
        return {
          thread:
            params.threadId === parent
              ? thread
              : { ...thread, id: side, attachedToThreadId: attached, forkedFromId: parent }
        }
      }
      if (method === 'imageOriginal') {
        return { data: data64, total: data64.length, header: data64 }
      }
      throw new Error('unexpected call')
    }
    rememberDesktopSide(side, { home, parent, cwd: directory(cwd)!, persistent: true })
    const data = [
      path,
      join(home, 'outside.png'),
      join(root, 'token.png'),
      join(root, 'gone.png')
    ].map((file, i) => ({ turnId: 'turn', item: { type: 'imageView', id: String(i), path: file } }))
    const index = await desktopCatalog(home)
    const previews = await desktopPreviews(side, cwd, home, { data }, undefined, () =>
      imageProject(index, parent, cwd, call)
    )
    expect(previews.size).toBe(1)
    const key = previews.get(data[0])!.url!
    const { image } = historyWindows(
      () => ({ home, connect: async () => ({ call, close() {} }) }),
      desktopCatalog,
      checkedThread
    )
    expect((await image(side, key, 0)).data).toBe(data64)
    await expect(image(parent, key, 0)).rejects.toThrow()
    attached = randomUUID()
    await expect(image(side, key, 0)).rejects.toThrow()
    attached = parent
    allowed = false
    await expect(image(side, key, 0)).rejects.toThrow()
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})

it('projects verified reply, viewed and generated images without reading code examples or files outside the project', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-reply-'))
  try {
    const cwd = join(dir, 'project')
    await mkdir(cwd)
    await writeFile(join(cwd, 'test image.png'), 'fixture')
    await writeFile(join(dir, 'private.png'), 'out of scope')
    const data64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
    const reads: unknown[] = []
    const call: Call = async (method, args) => {
      reads.push([method, args.key])
      return { data: data64, total: data64.length, header: data64 }
    }
    const data = [
      { type: 'agentMessage', id: 'reply', text: 'Before ![chart](test%20image.png) after' },
      { type: 'imageView', id: 'view', path: join(cwd, 'test image.png') },
      {
        type: 'imageGeneration',
        id: 'generated',
        status: 'completed',
        originalDigest: 'a'.repeat(64)
      },
      { type: 'agentMessage', id: 'outside', text: '![private](../private.png)' },
      { type: 'agentMessage', id: 'code', text: '`![example](test%20image.png)`' }
    ].map((item) => ({ turnId: 'turn', item }))
    const previews = await desktopPreviews('thread', cwd, dir, { data })
    expect(reads).toEqual([])
    const key = previews.get(data[1])!.url!
    expect(key).toMatch(/^orca-codex-image:/)
    await expect(originalChunk(call, 'different', cwd, key, 0)).rejects.toThrow()
    await expect(originalChunk(call, 'thread', dir, key, 0)).rejects.toThrow()
    expect((await originalChunk(call, 'thread', cwd, key, 0)).mime).toBe('image/png')
    await writeFile(join(cwd, 'test image.png'), 'changed')
    await expect(originalChunk(call, 'thread', cwd, key, 0)).rejects.toThrow()
    expect(reads).toHaveLength(1)
    expect(previews.size).toBe(3)
    const { page } = projectPage({ data }, { state: 'done' }, null, previews)
    expect(
      page.messages.flatMap((m) => m.blocks.filter((b) => b.type === 'image-ref'))
    ).toHaveLength(3)
    expect(page.messages.at(-1)?.blocks.map((b) => b.type)).toEqual(['text', 'image-ref', 'text'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
it('round trips original image bytes over bounded frames after the Desktop bridge reconnects', async () => {
  const raw = Buffer.alloc(950000, 173)
  raw.set([137, 80, 78, 71, 13, 10, 26, 10])
  const url = `data:image/png;base64,${raw.toString('base64')}`
  const item = { type: 'userMessage', id: 'user', content: [{ type: 'image', url }] }
  const client = {
    getConversation: () => null,
    sendRequest: async () => ({ data: [{ turnId: 'turn', item }], nextCursor: null })
  }
  const invoke = runInNewContext(`(${invokeDesktop})`, {
    crypto: globalThis.crypto,
    TextEncoder
  })
  const result = await invoke({ client }, 'thread/items/list', { threadId: 'thread', limit: 60 })
  expect(JSON.stringify(result).length).toBeLessThan(1000)
  const previews = await desktopPreviews('thread', '/project', '/home', result)
  const { page } = projectPage(result, { state: 'done' }, null, previews)
  const image = page.messages.flatMap((m) => m.blocks).find((b) => b.type === 'image-ref')
  if (image?.type !== 'image-ref' || !image.url) {
    throw new Error('missing image')
  }
  const key = image.url,
    bridge = { client }
  const call: Call = (method, args) => invoke(bridge, method, args)
  const restored = await readOriginalImage(
    key,
    (offset) => originalChunk(call, 'thread', '/project', key, offset),
    new AbortController().signal
  )
  expect(restored === url).toBe(true)
})
