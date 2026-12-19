import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createDesktopSender } from './local-codex-send'
import { recordDelivery } from './local-codex-message'

it('reserves a request before enqueue, verifies the receipt and never replays an ambiguous write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-queue-'))
  await mkdir(join(root, 'sqlite'))
  const db = new DatabaseSync(join(root, 'sqlite', 'codex.db'))
  try {
    const id = randomUUID()
    db.exec(
      'CREATE TABLE local_thread_catalog(host_id TEXT,thread_id TEXT,display_title TEXT,cwd TEXT,project_id TEXT,source_recency_at REAL,source_created_at REAL,missing_candidate INTEGER)'
    )
    db.prepare("INSERT INTO local_thread_catalog VALUES ('local',?,'fixture',?,NULL,0,0,0)").run(
      id,
      root
    )
    let writes = 0
    let fault = ''
    const turnId = randomUUID()
    const operations: [string, object][] = []
    const direct = createDesktopSender(root, join(root, 'receipts'), async () => ({
      close() {},
      async call(method, params) {
        const status = {
          type:
            fault === 'cold'
              ? 'notLoaded'
              : fault === 'idle' || fault === 'interrupted'
                ? 'idle'
                : 'active',
          activeFlags: fault === 'waiting' ? ['waitingOnApproval'] : []
        }
        const thread = { id, cwd: fault === 'cwd' ? join(root, 'other') : root, status }
        if (method === 'thread/list') {
          return { data: fault === 'account' ? [] : [thread] }
        }
        if (method === 'thread/read') {
          return { thread }
        }
        if (method === 'thread/turns/list') {
          return {
            data: [
              {
                id: turnId,
                status:
                  fault === 'idle'
                    ? 'completed'
                    : fault === 'interrupted'
                      ? 'interrupted'
                      : 'inProgress'
              }
            ]
          }
        }
        operations.push([method, params])
        if (method === 'continueInterrupted') {
          return { status: 'started' }
        }
        if (method === 'promote') {
          if (fault === 'timeout') {
            throw new Error('reply lost')
          }
          return { status: fault === 'edited' ? 'stale' : 'steered' }
        }
        if (method === 'thread/resume') {
          return { thread: { ...thread, status: { type: 'idle' } } }
        }
        if (method === 'turn/start') {
          return { turn: { id: randomUUID() } }
        }
        if (method === 'turn/steer') {
          return { turnId: fault === 'wrong-turn' ? randomUUID() : turnId }
        }
        if (method === 'turn/interrupt') {
          return {}
        }
        if (method !== 'thread/queue/add') {
          throw new Error('unexpected method')
        }
        writes++
        if (fault === 'timeout') {
          throw new Error('lost response')
        }
        return {
          queuedSubmission: {
            ...params,
            id: randomUUID(),
            ...(fault === 'receipt' ? { clientUserMessageId: randomUUID() } : {})
          }
        }
      }
    }))
    const send = (thread: string, request: string, text: string) =>
      direct(thread, request, text, { mode: 'queue' })
    const first = randomUUID()
    const results = await Promise.all([send(id, first, 'hello'), send(id, first, 'hello')])
    expect(results).toContain('queued')
    expect(await send(id, first, 'hello')).toBe('queued')
    expect(writes).toBe(1)
    for (const reason of ['account', 'cwd']) {
      fault = reason
      expect(await send(id, randomUUID(), 'hello')).toBe('unavailable')
    }
    expect(writes).toBe(1)
    for (const reason of ['timeout', 'receipt']) {
      fault = reason
      const request = randomUUID()
      expect(await send(id, request, 'hello')).toBe('unknown')
      expect(await send(id, request, 'hello')).toBe('unknown')
    }
    expect(writes).toBe(3)
    operations.length = 0
    fault = 'waiting'
    expect(await direct(id, randomUUID(), 'blocked')).toBe('unavailable')
    fault = ''
    expect(await direct(id, randomUUID(), '', { mode: 'interrupt', turnId: randomUUID() })).toBe(
      'unavailable'
    )
    expect(await direct(id, randomUUID(), 'stale', { mode: 'steer', turnId: randomUUID() })).toBe(
      'unavailable'
    )
    expect(operations).toHaveLength(0)
    const request = randomUUID()
    const message = 'quoted "input"\n${notCode}'
    expect(await direct(id, request, message)).toBe('steered')
    expect(await direct(id, request, message)).toBe('steered')
    expect(operations).toEqual([
      [
        'turn/steer',
        {
          threadId: id,
          expectedTurnId: turnId,
          clientUserMessageId: request,
          input: [{ type: 'text', text: message, text_elements: [] }]
        }
      ]
    ])
    expect(await direct(id, randomUUID(), '', { mode: 'interrupt', turnId })).toBe('stopping')
    expect(operations.at(-1)).toEqual(['turn/interrupt', { threadId: id, turnId }])
    fault = 'wrong-turn'
    expect(await direct(id, randomUUID(), 'uncertain')).toBe('unknown')
    fault = 'idle'
    expect(await direct(id, randomUUID(), 'stale', { mode: 'steer', turnId })).toBe('unavailable')
    expect(await direct(id, randomUUID(), 'new', { mode: 'start', turnId })).toBe('started')
    fault = 'cold'
    expect(await direct(id, randomUUID(), 'resume')).toBe('started')
    expect(operations.map(([method]) => method)).toEqual([
      'turn/steer',
      'turn/interrupt',
      'turn/steer',
      'turn/start',
      'thread/resume',
      'turn/start'
    ])
    fault = ''
    operations.length = 0
    const url = 'data:image/png;base64,aGVsbG8='
    const imageRequest = randomUUID()
    expect(await direct(id, imageRequest, '', { mode: 'queue' }, [url])).toBe('queued')
    expect(operations.at(-1)?.[1]).toMatchObject({ input: [{ type: 'image', url }] })
    expect(
      await direct(id, imageRequest, '', { mode: 'queue' }, [url.replace('aGVsbG8=', 'd29ybGQ=')])
    ).not.toBe('queued')
    expect(await direct(id, randomUUID(), 'look', { mode: 'steer', turnId }, [url])).toBe('steered')
    expect(operations.at(-1)?.[1]).toMatchObject({
      input: [
        { type: 'image', url },
        { type: 'text', text: 'look' }
      ]
    })
    expect(await direct(id, randomUUID(), '', { mode: 'interrupt', turnId }, [url])).toBe('invalid')
    expect(await direct(id, randomUUID(), 'look', undefined, ['file:///private'])).toBe('invalid')
    operations.length = 0
    const promote = {
      mode: 'promote' as const,
      turnId,
      messageId: randomUUID(),
      revision: 'a'.repeat(64)
    }
    const click = () => direct(id, randomUUID(), '', promote)
    fault = ''
    expect(await direct(id, randomUUID(), '', { ...promote, turnId: randomUUID() })).toBe(
      'unavailable'
    )
    expect(operations).toHaveLength(0)
    fault = 'edited'
    expect(await click()).toBe('unavailable')
    fault = ''
    promote.revision = 'b'.repeat(64)
    expect(await Promise.all([click(), click()])).toContain('steered')
    expect(await click()).toBe('steered')
    expect(operations.map(([m]) => m)).toEqual(['promote', 'promote'])
    promote.messageId = randomUUID()
    fault = 'timeout'
    expect(await click()).toBe('unknown')
    expect(await click()).toBe('unknown')
    expect(operations).toHaveLength(3)
    const resume = { mode: 'continue', turnId } as const
    const again = () => direct(id, randomUUID(), '', resume)
    expect(await again()).toBe('unavailable')
    fault = 'idle'
    expect(await again()).toBe('unavailable')
    fault = 'interrupted'
    expect(await direct(id, randomUUID(), 'draft', resume)).toBe('invalid')
    expect(await direct(id, randomUUID(), '', { ...resume, turnId: randomUUID() })).toBe(
      'unavailable'
    )
    expect(await Promise.all([again(), again()])).toContain('started')
    expect(await again()).toBe('started')
    expect(operations.slice(3)).toEqual([['continueInterrupted', { threadId: id, turnId }]])
    const writesBeforeRemoval = writes
    db.exec('UPDATE local_thread_catalog SET missing_candidate=1')
    expect(await send(id, randomUUID(), 'hello')).toBe('unavailable')
    expect(writes).toBe(writesBeforeRemoval)
    expect(writes).toBe(4)
  } finally {
    db.close()
    await rm(root, { recursive: true, force: true })
  }
})

it('confirms consumption only by the matching native user item and settles its own turn', () => {
  const receipts = new Map()
  const item = { type: 'UserMessage', client_id: 'request' }
  recordDelivery(receipts, 'target', {
    type: 'item_completed',
    thread_id: 'other',
    turn_id: 'a',
    item
  })
  expect(receipts.size).toBe(0)
  recordDelivery(receipts, 'target', {
    type: 'item_completed',
    thread_id: 'target',
    turn_id: 'a',
    item
  })
  recordDelivery(receipts, 'target', { type: 'task_complete', turn_id: 'b' })
  expect(receipts.get('request').state).toBe('received')
  recordDelivery(receipts, 'target', { type: 'task_complete', turn_id: 'a' })
  expect(receipts.get('request').state).toBe('completed')
})
