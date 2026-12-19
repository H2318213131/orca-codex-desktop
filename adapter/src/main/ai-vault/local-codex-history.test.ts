import type { NativeChatMessage } from '../../shared/native-chat/native-chat-types'
import { afterEach, describe, expect, it } from 'vitest'
import { appendFile, link, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { createLocalCodexHistory } from './local-codex-history'
function messageText(message: NativeChatMessage) {
  return message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
}

const a = '00000000-0000-4000-8000-000000000001'
const b = '00000000-0000-4000-8000-000000000002'
const roots: string[] = []
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'orca-local-history-'))
  roots.push(root)
  await mkdir(join(root, 'sessions'))
  await mkdir(join(root, 'archived_sessions'))
  return {
    root,
    api: createLocalCodexHistory(root),
    file: (id: string, archived = false) =>
      join(
        root,
        archived ? 'archived_sessions' : 'sessions',
        `rollout-2026-01-01T00-00-00-${id}.jsonl`
      )
  }
}
afterEach(async () => {
  for (const path of roots.splice(0)) {
    await rm(path, { recursive: true, force: true })
  }
})
const line = (type: string, payload: unknown, ordinal: number) =>
  `${JSON.stringify({ type, payload, ordinal })}\n`
const meta = (id: string, extra = {}) => line('session_meta', { id, cwd: 'project', ...extra }, 0)
const msg = (value: string, n = 1) =>
  line('event_msg', { type: 'agent_message', message: value }, n)
const item = (value: string, n: number) =>
  line(
    'event_msg',
    {
      type: 'item_completed',
      item: { id: String(n), type: 'AgentMessage', content: [{ type: 'output_text', text: value }] }
    },
    n
  )

describe('native Codex history', () => {
  it('keeps real repeats, merges legacy event mirrors and displays tools as inert text', async () => {
    const { api, file } = await fixture()
    const reply = line(
      'response_item',
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'same' }] },
      2
    )
    const call = line(
      'response_item',
      { type: 'function_call', name: 'example', arguments: '{}', call_id: 'x' },
      3
    )
    const result = line(
      'response_item',
      {
        type: 'function_call_output',
        call_id: 'x',
        output: '<img src="https://example.invalid"> in output'
      },
      4
    )
    await writeFile(file(a), meta(a) + msg('same') + reply + msg('same') + reply + call + result)
    const page = await api.read(a)
    expect(page.messages.map((m) => m.role)).toEqual([
      'assistant',
      'assistant',
      'assistant',
      'tool'
    ])
    expect(page.messages[2].blocks[0]).toMatchObject({
      type: 'tool-call',
      name: 'example',
      callId: 'x'
    })
    expect(page.messages[3].blocks[0]).toMatchObject({
      type: 'tool-result',
      callId: 'x',
      output: expect.stringContaining('example.invalid')
    })
  })
  it('does not return cached contents after a change in visibility', async () => {
    const { api, file } = await fixture()
    await writeFile(file(a), meta(a) + msg('visible'))
    await api.list()
    expect(messageText((await api.read(a)).messages[0]!)).toBe('visible')
    await writeFile(file(a), meta(a, { account_scoped: true }) + msg('restricted'))
    await expect(api.read(a)).rejects.toThrow()
    expect((await api.list()).threads).toEqual([])
  })
  it('lists ordinary and archived compressed records without creating a store and ignores torn tails', async () => {
    const { root, api, file } = await fixture()
    await writeFile(file(a), meta(a) + msg('hello') + msg('pending').trim())
    await writeFile(`${file(b, true)}.zst`, zstdCompressSync(meta(b) + msg('archived')))
    await writeFile(
      join(root, 'session_index.jsonl'),
      JSON.stringify({ id: a, thread_name: 'Desktop' })
    )
    const before = await readdir(root, { recursive: true })
    expect((await api.list()).threads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'Desktop', archived: false }),
        expect.objectContaining({ id: b, archived: true })
      ])
    )
    expect((await api.read(a)).messages.map(messageText)).toEqual(['hello'])
    expect(messageText((await api.read(b)).messages[0]!)).toBe('archived')
    await appendFile(file(a), '\n')
    expect(messageText((await api.read(a)).messages.at(-1)!)).toBe('pending')
    expect(await readdir(root, { recursive: true })).toEqual(before)
  })
  it('checks physical parent visibility and the exact decoded fork cutoff', async () => {
    const { api, file } = await fixture()
    const parent = (restricted: boolean) =>
      meta(a, { history_mode: 'paginated', account_scoped: restricted }) + item('共同', 1)
    const prefix = parent(false)
    await writeFile(
      `${file(a, true)}.zst`,
      zstdCompressSync(prefix + item('private later turn', 2))
    )
    await writeFile(
      file(b),
      meta(b, {
        history_mode: 'paginated',
        history_base: {
          thread_id: a,
          end_ordinal_exclusive: 2,
          end_byte_offset: Buffer.byteLength(prefix)
        }
      }) + item('child', 3)
    )
    expect((await api.read(b)).messages.map(messageText)).toEqual(['共同', 'child'])
    await writeFile(`${file(a, true)}.zst`, zstdCompressSync(parent(true)))
    await expect(api.read(b)).rejects.toThrow()
  })
  it('rejects scoped, mismatched and hard-linked files even on direct reads', async () => {
    const { root, api, file } = await fixture()
    await writeFile(file(a), meta(a, { account_scoped: true }) + msg('hidden'))
    await writeFile(file(b), meta(a))
    expect((await api.list()).threads).toEqual([])
    await expect(api.read(a)).rejects.toThrow()
    await expect(api.read(b)).rejects.toThrow()
    await writeFile(file(a), meta(a))
    await link(file(a), join(root, 'outside'))
    await expect(api.read(a)).rejects.toThrow()
    await expect(api.read('../outside')).rejects.toThrow()
  })
  it('pages in order and invalidates a cursor on replacement', async () => {
    const { api, file } = await fixture()
    await writeFile(
      file(a),
      meta(a) + Array.from({ length: 91 }, (_, i) => msg(String(i), i + 1)).join('')
    )
    const page = await api.read(a)
    expect(messageText(page.messages[0]!)).toBe('11')
    expect(messageText((await api.read(a, page.older!)).messages.at(-1)!)).toBe('10')
    await writeFile(file(a), meta(a) + msg('replacement'))
    await expect(api.read(a, page.older!)).rejects.toThrow()
  })
})
