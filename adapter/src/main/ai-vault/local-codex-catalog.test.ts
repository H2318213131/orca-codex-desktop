import { liveProjectLayout } from './local-codex-catalog'
import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import { it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, mkdtemp, stat, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createLocalCodexHistory } from './local-codex-history'
function messageText(message: NativeChatMessage) {
  return message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
}

it('uses committed desktop metadata, preserves project overrides and rejects restricted reads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-catalog-'))
  const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
  const path = join(root, 'sqlite', 'codex.db')
  await mkdir(join(root, 'sqlite'))
  await mkdir(join(root, 'sessions'))
  const db = new DatabaseSync(path)
  const prefs = new DatabaseSync(join(root, '.codex-global-state.sqlite'))
  try {
    prefs.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)')
    const set = prefs.prepare("INSERT INTO settings VALUES('global',?,?)")
    for (const [key, value] of Object.entries({
      'local-projects': {
        a: { name: 'A', rootPaths: ['/a'] },
        b: { name: 'B', rootPaths: ['/b'] }
      },
      'project-order': ['b', 'a'],
      'projectless-thread-ids': [id(2)],
      'thread-project-assignments': { [id(1)]: { projectId: 'b' } },
      'pinned-thread-ids': [id(2)],
      'sidebar-project-thread-orders': { b: { threadIds: [id(1)] } }
    })) {
      set.run(key, JSON.stringify(value))
    }
    db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    const add = db.prepare("INSERT INTO local_thread_catalog VALUES(?,?,?,'/a',NULL,?,?,?)")
    for (let i = 1; i <= 5; i++) {
      add.run(
        i === 4 ? 'remote' : 'local',
        id(i),
        `desktop ${i}`,
        i === 3 ? 1 : i,
        i,
        Number(i === 5)
      )
      await writeFile(
        join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id(i)}.jsonl`),
        `${JSON.stringify({ type: 'session_meta', payload: { id: id(i), account_scoped: i === 1, cwd: '/a' } })}\n${JSON.stringify({ type: 'event_msg', payload: { type: 'agent_message', message: 'fixture' } })}\n`
      )
    }
    db.exec('BEGIN')
    add.run('local', id(6), 'pending', 8, 8, 0)
    const before = await Promise.all(
      [path, `${path}-wal`, `${path}-shm`].map(async (p) => {
        const info = await stat(p)
        return [info.size, info.mtimeMs]
      })
    )
    const api = createLocalCodexHistory(root, false)
    const list = await api.list()
    expect(list.projects.map((p) => p.name)).toEqual(['B', 'A'])
    expect(list.threads.map((r) => r.id)).toEqual([id(2), id(3), id(1)])
    expect(list.threads[0]).toMatchObject({ group: 'chats', pinned: true })
    expect(list.threads[1]).toMatchObject({ group: 'a' })
    expect(list.threads[2]).toMatchObject({
      title: 'desktop 1',
      group: 'b',
      order: 0,
      access: 'restricted'
    })
    await expect(api.read(id(1))).rejects.toThrow()
    expect(messageText((await api.read(id(2))).messages[0]!)).toBe('fixture')
    expect(
      await Promise.all(
        [path, `${path}-wal`, `${path}-shm`].map(async (p) => {
          const info = await stat(p)
          return [info.size, info.mtimeMs]
        })
      )
    ).toEqual(before)
    expect((await readdir(root)).sort()).toEqual([
      '.codex-global-state.sqlite',
      'sessions',
      'sqlite'
    ])
    db.exec('COMMIT')
    expect((await api.list()).threads[0]).toMatchObject({ id: id(6), access: 'unavailable' })
    const authorized = createLocalCodexHistory(root, true)
    expect(
      (await authorized.list()).threads.find((row) => row.id === id(1))?.access
    ).toBeUndefined()
    expect(messageText((await authorized.read(id(1))).messages[0]!)).toBe('fixture')
    expect(await authorized.desktopUrl(id(1))).toBe(`codex://threads/${id(1)}`)
    await expect(authorized.desktopUrl('https://example.invalid')).rejects.toThrow()
    await expect(authorized.read(id(4))).rejects.toThrow()
    db.prepare('UPDATE local_thread_catalog SET missing_candidate=1 WHERE thread_id=?').run(id(1))
    await expect(authorized.read(id(1))).rejects.toThrow()
    await expect(authorized.desktopUrl(id(1))).rejects.toThrow()
    const prefix = `${JSON.stringify({
      type: 'session_meta',
      ordinal: 0,
      payload: { id: id(4), history_mode: 'paginated', account_scoped: true }
    })}\n`
    await writeFile(join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id(4)}.jsonl`), prefix)
    const child = `${[
      {
        type: 'session_meta',
        ordinal: 1,
        payload: {
          id: id(2),
          account_scoped: true,
          history_mode: 'paginated',
          history_base: {
            thread_id: id(4),
            end_ordinal_exclusive: 1,
            end_byte_offset: Buffer.byteLength(prefix)
          }
        }
      },
      {
        type: 'event_msg',
        ordinal: 2,
        payload: {
          type: 'item_completed',
          item: {
            id: 'reply',
            type: 'AgentMessage',
            content: [{ type: 'output_text', text: 'child only' }]
          }
        }
      }
    ]
      .map((row) => JSON.stringify(row))
      .join('\n')}\n`
    await writeFile(join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id(2)}.jsonl`), child)
    const partial = await authorized.read(id(2))
    expect(partial.partial).toBe(true)
    expect(partial.messages.map(messageText)).toEqual(['child only'])
  } finally {
    db.close()
    prefs.close()
    await rm(root, { recursive: true, force: true })
  }
})
it('coalesces a duplicate Desktop root without losing assigned sessions or merging namesakes', () => {
  const prefs = new Map<string, unknown>([
    ['thread-project-assignments', { explicit: { projectId: 'first' } }],
    ['app-server-project-id-by-legacy-project-id-by-host', { local: { first: 'alias' } }],
    ['projectless-thread-ids', ['chat']]
  ])
  const live = liveProjectLayout(prefs, {
    status: 'ok',
    order: ['second', 'first', 'other-id'],
    rows: [
      { id: 'first', name: 'One', rootPaths: ['E:\\Example\\'], revision: 'a' },
      { id: 'second', name: 'One', rootPaths: ['e:/example'], revision: 'b' },
      { id: 'other-id', name: 'One', rootPaths: ['D:/example'], revision: 'c' }
    ]
  })!
  expect(live.projects).toMatchObject([
    { id: 'second', merged: true, revision: 'b' },
    { id: 'other-id', revision: 'c' }
  ])
  const place = (id: string, native: string) =>
    live.place({ id, project: 'e:/example', title: '', archived: false, updated: 0 }, native).group
  expect(place('explicit', 'other-id')).toBe('second')
  expect(place('one', 'alias')).toBe('second')
  expect(place('two', 'second')).toBe('second')
  expect(place('chat', 'first')).toBe('chats')
})

it('replaces stale saved pins with the live order, including after the last unpin', () => {
  const prefs = new Map([['pinned-thread-ids', ['old']]])
  const response = { status: 'ok', order: [], rows: [] }
  const row = { id: 'old', project: '', title: '', archived: false, updated: 1 }
  expect(liveProjectLayout(prefs, response)!.place(row).pinned).toBe(true)
  const live = liveProjectLayout(prefs, { ...response, pinnedThreadIds: ['first', 'second'] })!
  expect(live.place(row).pinned).toBe(false)
  expect(live.place({ ...row, id: 'second' })).toMatchObject({ pinned: true, order: 1 })
  expect(liveProjectLayout(prefs, { ...response, pinnedThreadIds: [] })!.place(row).pinned).toBe(
    false
  )
})
it('uses the live Desktop project set even when the saved snapshot still contains a removed project', () => {
  const prefs = new Map<string, unknown>([
    ['local-projects', { old: { rootPaths: ['/old'] } }],
    ['project-order', ['old']]
  ])
  const live = liveProjectLayout(prefs, {
    status: 'ok',
    order: ['second', 'first'],
    rows: [
      { id: 'first', name: 'One', rootPaths: ['/one'], revision: 'a' },
      { id: 'second', name: 'Two', rootPaths: ['/two'], revision: 'b' }
    ]
  })!
  expect(live.projects.map((p) => [p.id, p.revision])).toEqual([
    ['second', 'b'],
    ['first', 'a']
  ])
  expect(
    live.place({ id: 'chat', project: '/old', title: 'keep', archived: false, updated: 1 }).group
  ).toBe('other')
  expect(liveProjectLayout(prefs, { status: 'ok', order: [], rows: [] })?.projects).toEqual([])
  expect(liveProjectLayout(prefs, { status: 'unavailable' })).toBeNull()
})
