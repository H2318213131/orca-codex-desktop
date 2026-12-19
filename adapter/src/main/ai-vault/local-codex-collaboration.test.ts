import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { createCodexCollaboration } from './local-codex-collaboration'
import { desktopAgentId } from '../runtime/agent-conversations/desktop-codex-address'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'

it('keeps Desktop participation opt-in, fences revoked reads, and never inherits an earlier grant', async () => {
  const home = await mkdtemp(join(tmpdir(), 'orca-cooperation-'))
  await mkdir(join(home, 'sqlite'))
  const db = new DatabaseSync(join(home, 'sqlite', 'codex.db'))
  try {
    const id = randomUUID()
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,NULL,0,0,0)").run(
      id,
      home
    )
    let allowed = true
    let archived = false
    const thread = { id, cwd: home, status: { type: 'idle' } }
    const registry = createCodexCollaboration(
      () => ({
        home,
        receipts: home,
        connect: async () => ({
          close() {},
          async call(method) {
            if (method === 'thread/list') {
              return { data: allowed ? [thread] : [] }
            }
            if (method === 'thread/read') {
              return { thread }
            }
            throw new Error('unexpected method')
          }
        })
      }),
      async () => archived
    )
    expect(registry.list()).toHaveLength(0)
    expect(await registry.set(id)).toBeNull()
    const first = await registry.set(id, true)
    if (!first) {
      throw new Error('no agent')
    }
    expect(isOrcaSessionId(first)).toBe(true)
    expect(desktopAgentId(`orca_session_id:${first}`)).toBe(first)
    expect(desktopAgentId(id)).toBeUndefined()
    expect(await registry.set(id, true)).toBe(first)
    const binding = registry.get(first)
    if (!binding) {
      throw new Error('not registered')
    }
    allowed = false
    await expect(registry.read(binding, async () => 1)).rejects.toThrow()
    allowed = true
    await expect(
      registry.read(binding, async () => {
        await registry.set(id, false)
        return 'delayed'
      })
    ).rejects.toThrow()
    expect(registry.get(first)).toBeUndefined()
    expect(await registry.set(id, true)).not.toBe(first)
    await expect(registry.read(binding, async () => 1)).rejects.toThrow()
    registry.revoke(id)
    archived = true
    await expect(registry.set(id, true)).rejects.toThrow()
    expect(registry.list()).toHaveLength(0)
  } finally {
    db.close()
    await rm(home, { recursive: true, force: true })
  }
})
