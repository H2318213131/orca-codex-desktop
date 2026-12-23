import { expect, it } from 'vitest'
import { createSkydiveChannel } from './skydive-channel'

it('revoking an outstanding UAC request invalidates it even after a new opt-in', async () => {
  const commands: string[] = []
  let allow!: () => void
  const pending = new Promise<void>((resolve) => {
    allow = resolve
  })
  const channel = createSkydiveChannel({
    start: async () => {
      await pending
      return 'connected'
    },
    open: async () => {
      throw new Error('not requested')
    },
    exchange: async (_, command) => {
      commands.push(command.op)
      return 'ready'
    }
  })
  const connecting = channel.call({ op: 'connect', request: 'a' }, () => true)
  channel.revoke()
  allow()
  expect(await connecting).toBe('unavailable')
  expect(await channel.call({ op: 'status' }, () => true)).toBe('disconnected')
  expect(commands).toEqual(['disable'])
})
it('never repeats an uncertain send or dispatches through a revoked helper', async () => {
  let attempts = 0
  const channel = createSkydiveChannel({
    start: async () => 'connected',
    open: async () => {
      throw new Error('not requested')
    },
    exchange: async (_, cmd, check) => {
      if (cmd.op === 'send' && check()) {
        attempts++
        throw new Error('lost response')
      }
      return 'ready'
    }
  })
  const op = { op: 'send' as const, request: 'one', text: 'fixture' }
  expect(await channel.call(op, () => true)).toBe('disconnected')
  expect(await channel.call({ op: 'connect', request: 'two' }, () => true)).toBe('ready')
  expect(await channel.call({ ...op, request: 'three' }, () => true)).toBe('unknown')
  expect(await channel.call({ ...op, request: 'three' }, () => true)).toBe('stale')
  channel.revoke()
  expect(await channel.call({ ...op, request: 'four' }, () => true)).toBe('disconnected')
  expect(attempts).toBe(1)
})
