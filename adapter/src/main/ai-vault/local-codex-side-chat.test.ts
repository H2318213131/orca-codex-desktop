import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { it, expect } from 'vitest'
import { forkDesktopChat } from './local-codex-side-chat'
import { appendDesktopSides } from './local-codex-pinned-sides'
import { desktopSide } from './local-codex-verified'
import type { Call } from './local-codex-connection'

it('exposes a pinned side tab only under its verified local owner and checkout', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-pin-'))
  await mkdir(join(home, 'sqlite'))
  const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
  try {
    const parent = randomUUID(),
      id = randomUUID()
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,'p',0,0,0)").run(
      parent,
      home
    )
    const owner = { id: parent, cwd: home, status: { type: 'idle' } }
    const child = { ...owner, id, attachedToThreadId: parent, forkedFromId: parent }
    const threads = [
      { id: parent, project: 'Local', group: 'p', title: 'Owner', updated: 1, archived: false }
    ]
    const pins = [{ id, parent, title: 'Side' }]
    const load = (fields: Record<string, unknown>) =>
      appendDesktopSides(
        home,
        async (method, params) => {
          if (method === 'thread/list') {
            return { data: [owner] }
          }
          if (method === 'thread/read' && params.includeTurns === false) {
            return { thread: params.threadId === parent ? owner : { ...child, ...fields } }
          }
          throw new Error('unexpected request')
        },
        threads,
        pins
      )
    await load({ cwd: join(home, 'other') })
    await load({ attachedToThreadId: randomUUID() })
    await load({ ephemeral: true })
    expect(threads).toHaveLength(1)
    expect(desktopSide(home, id)).toBeUndefined()
    await load({})
    expect(threads[1]).toMatchObject({ id, sideParent: parent, pinned: true, group: 'p' })
    expect(desktopSide(home, id)?.parent).toBe(parent)
    threads.pop()
    const loaded = randomUUID()
    await appendDesktopSides(
      home,
      async (method, params) => {
        if (method === 'thread/loaded/list') {
          return {
            data: [loaded],
            sides: [
              { id: loaded, parent },
              { id, parent }
            ]
          }
        }
        if (method === 'thread/list') {
          return { data: [owner] }
        }
        if (method === 'thread/read') {
          return { thread: params.threadId === parent ? owner : { ...child, id: params.threadId } }
        }
        throw new Error('unexpected request')
      },
      threads,
      pins
    )
    expect(threads.map((t) => t.id)).toEqual([parent, id, loaded])
    expect(threads[2]).toMatchObject({ sideParent: parent, pinned: false })
    expect(desktopSide(home, loaded)?.parent).toBe(parent)
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})

it('only sends to an empty native side chat bound to this parent', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-side-'))
  await mkdir(join(home, 'sqlite'))
  const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
  try {
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    const add = (id: string) =>
      db
        .prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,'p',0,0,0)")
        .run(id, home)
    const id = randomUUID(),
      other = randomUUID()
    add(id)
    add(other)
    const sent: unknown[] = []
    let target = id
    let parent = id
    const call: Call = async (method, params) => {
      if (method === 'projects') {
        return {
          status: 'ok',
          order: ['p'],
          rows: [{ id: 'p', name: 'fixture', rootPaths: [home] }]
        }
      }
      if (method === 'sideChat') {
        return { status: 'ok', threadId: target, persistent: true }
      }
      const thread = { id: target, cwd: home, status: { type: 'idle' } }
      if (method === 'thread/list') {
        return { data: [{ ...thread, id }] }
      }
      if (method === 'thread/read') {
        return { thread: { ...thread, attachedToThreadId: parent, forkedFromId: id } }
      }
      if (method === 'thread/turns/list') {
        return { data: [] }
      }
      sent.push([method, params.threadId, params.input])
      return { turn: { id: randomUUID() } }
    }
    const cfg = { home, receipts: home, connect: async () => ({ call, close() {} }) }
    const start = () =>
      forkDesktopChat(cfg, call, { kind: 'sideChat', id, question: 'test question' }, home)
    expect((await start()).status).toBe('unknown')
    target = other
    expect((await start()).status).toBe('unknown')
    target = randomUUID()
    parent = other
    expect((await start()).status).toBe('unknown')
    target = randomUUID()
    parent = id
    expect((await start()).sideDelivery).toBe('sent')
    expect(sent).toEqual([
      ['turn/start', target, [{ type: 'text', text: 'test question', text_elements: [] }]]
    ])
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})
