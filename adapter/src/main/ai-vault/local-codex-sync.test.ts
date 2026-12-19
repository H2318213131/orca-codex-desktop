import { expect, it, vi } from 'vitest'
import * as append from './local-codex-append'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLocalCodexHistory } from './local-codex-history'
import { savedEvent, savedActivity, unknownActivity } from './local-codex-activity'

const id = '00000000-0000-4000-8000-000000000123'
function event(type: string, turn_id = 't1', extra = {}) {
  return {
    timestamp: new Date().toISOString(),
    type: 'event_msg',
    payload: { type, turn_id, ...extra }
  }
}
const line = (value: unknown) => `${JSON.stringify(value)}\n`

it('rechecks a growing transcript and publishes only the settled revision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-growing-'))
  const checkpoint = append.checkpoint
  const spy = vi.spyOn(append, 'checkpoint')
  try {
    await mkdir(join(root, 'sessions'))
    const path = join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id}.jsonl`)
    await writeFile(
      path,
      line({ type: 'session_meta', payload: { id } }) + line(event('task_started'))
    )
    const api = createLocalCodexHistory(root, false)
    const first = await api.read(id)
    await appendFile(path, line(event('agent_message', 't1', { message: 'progress' })))
    spy.mockImplementationOnce(async (file, position) => {
      await appendFile(file, line(event('task_complete')))
      return checkpoint(file, position)
    })
    const update = await api.sync(id, first.revision)
    expect(update.activity.state).toBe('done')
    expect(update.page?.messages).toHaveLength(1)
    await appendFile(path, line(event('task_started', 't2')))
    spy.mockImplementation(async (file, position) => {
      await appendFile(file, line(event('agent_message', 't2', { message: 'writing' })))
      return checkpoint(file, position)
    })
    await expect(api.sync(id, update.page!.revision)).rejects.toThrow('LOCAL_CODEX_REFRESH_BUSY')
  } finally {
    spy.mockRestore()
    await rm(root, { recursive: true, force: true })
  }
})

it('tracks committed appends, ignores torn records and invalidates a replaced transcript', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-activity-'))
  try {
    await mkdir(join(root, 'sessions'))
    const path = join(root, 'sessions', `rollout-2026-01-01T00-00-00-${id}.jsonl`)
    const head = line({ type: 'session_meta', payload: { id } })
    await writeFile(path, head + line(event('task_started')))
    const api = createLocalCodexHistory(root, false)
    const initial = await api.read(id)
    expect(initial.activity.state).toBe('working')
    expect((await api.list()).threads[0].activity?.state).toBe('working')
    expect((await api.sync(id, initial.revision)).page).toBeUndefined()
    await appendFile(
      path,
      line(event('agent_message', 't1', { message: 'first' })) + line(event('task_complete')).trim()
    )
    const mid = await api.sync(id, initial.revision)
    expect(mid.activity.state).toBe('working')
    expect(mid.page?.appendedFrom).toBe(initial.revision)
    expect(mid.page?.messages).toHaveLength(1)
    await appendFile(path, '\n')
    const done = await api.sync(id, mid.page!.revision)
    expect(done.activity.state).toBe('done')
    expect(done.page?.messages).toHaveLength(1)
    expect((await api.list()).threads[0].activity?.state).toBe('done')
    await writeFile(
      path,
      head + line(event('task_started', 't2')) + line(event('turn_aborted', 't2'))
    )
    const replaced = await api.sync(id, done.page!.revision)
    expect(replaced.activity.state).toBe('interrupted')
    expect(replaced.page?.appendedFrom).toBeUndefined()
    expect(replaced.page?.messages.map((message) => message.role)).toEqual(['system'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('uses the native Codex turn identity, freshness and terminal outcome', () => {
  const start = savedEvent(unknownActivity, event('task_started'))
  expect(start.lifecycle).toMatchObject({ turnId: 't1', state: 'working' })
  expect(savedActivity(savedEvent(start, event('task_complete', 'another'))).state).toBe('working')
  expect(savedActivity(start, Date.now() + 3600000).state).toBe('unverifiable')
  expect(
    savedActivity(savedEvent(start, event('task_complete', 't1', { error: 'failure' }))).state
  ).toBe('failed')
  expect(savedEvent(start, event('request_user_input')).state).toBe('waiting')
  expect(savedEvent(start, event('exec_approval_request')).state).toBe('permission')
})
