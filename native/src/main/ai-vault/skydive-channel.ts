import { randomUUID } from 'node:crypto'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runProcess } from '@orca/process-host'
import { windowsPowerShellPath } from '@orca/process-host/windows-system-binary'
import type { DesktopAction } from '../../shared/ai-vault/contracts/local-codex-actions'

type Command = Extract<DesktopAction, { kind: 'skydive' }>['command']
type Guard = () => boolean
type ChannelOptions = {
  start: (session: string, valid: Guard) => Promise<'connected' | 'declined' | 'unsupported'>
  open: (valid: Guard) => Promise<void>
  exchange?: typeof exchange
}

export async function launchHelper(
  script: string,
  mode: 'Worker' | 'Desktop',
  session: string,
  valid: Guard
) {
  if (process.platform !== 'win32' || !valid()) {
    return 'unsupported' as const
  }
  const result = await runProcess({
    program: windowsPowerShellPath(),
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-File',
      script,
      '-Mode',
      mode,
      '-OwnerId',
      String(process.pid),
      '-Session',
      session
    ],
    env: Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toLowerCase() !== 'psmodulepath')
    ),
    timeoutMs: 90000,
    maxOutputBytes: 2048
  })
  if (result.code === 1223) {
    return 'declined' as const
  }
  return result.code === 0 && !result.timedOut ? ('connected' as const) : ('unsupported' as const)
}

export async function openFromWorker(valid: Guard) {
  if (process.platform !== 'win32' || !valid() || !process.env.SystemRoot) {
    throw new Error('Unavailable')
  }
  await runProcess({
    program: join(process.env.SystemRoot, 'explorer.exe'),
    args: ['codex://skydive'],
    timeoutMs: 5000,
    maxOutputBytes: 256
  })
}

function exchange(session: string, command: Command, valid: Guard): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(`\\\\.\\pipe\\orca-sky-${session}`)
    const fail = () => {
      socket.destroy()
      reject(new Error('Skydive unavailable'))
    }
    socket.setTimeout(8500, fail)
    socket.once('error', fail)
    let reply = ''
    socket.once('connect', () => {
      if (!valid()) {
        fail()
        return
      }
      const text = command.op === 'send' ? ` ${Buffer.from(command.text).toString('base64')}` : ''
      socket.write(`${command.op + text}\n`)
    })
    socket.on('data', (bytes) => {
      reply += bytes.toString('ascii')
      if (reply.length > 64) {
        fail()
        return
      }
      if (reply.endsWith('\n')) {
        resolve(reply.trim())
        socket.destroy()
      }
    })
    socket.once('close', () => {
      if (!reply.endsWith('\n')) {
        fail()
      }
    })
  })
}

// One helper, one bound process. Revocation invalidates pending imports and every check before a write.
export function createSkydiveChannel(options: ChannelOptions) {
  const send = options.exchange ?? exchange
  const seen = new Set<string>()
  let active: string | undefined
  let epoch = 0
  let busy = false
  async function close(session: string) {
    const command = { op: 'disable', request: randomUUID() } as const
    // The helper has one pipe, which may still be finishing a send at revocation.
    for (let n = 0; n < 36; n++) {
      try {
        await send(session, command, () => true)
        return
      } catch {
        await delay(250, undefined, { ref: false })
      }
    }
  }
  function revoke() {
    epoch++
    const old = active
    active = undefined
    if (old) {
      void close(old)
    }
  }
  async function call(command: Command, allowed: Guard): Promise<string> {
    if (!allowed()) {
      return 'unavailable'
    }
    if (busy) {
      return 'busy'
    }
    if (command.op !== 'status') {
      if (seen.has(command.request)) {
        return 'stale'
      }
      seen.add(command.request)
      if (seen.size > 512) {
        seen.delete(seen.values().next().value!)
      }
    }
    const current = epoch
    const valid = () => current === epoch && allowed()
    busy = true
    try {
      if (command.op === 'disable') {
        revoke()
        return 'disabled'
      }
      if (!active && command.op === 'connect') {
        const fresh = randomUUID().replaceAll('-', '')
        const result = await options.start(fresh, valid)
        if (result !== 'connected') {
          return result
        }
        for (let n = 0; n < 15; n++) {
          if (!valid()) {
            void close(fresh)
            return 'unavailable'
          }
          try {
            const status = await send(fresh, { op: 'status' }, valid)
            if (!valid()) {
              void close(fresh)
              return 'unavailable'
            }
            active = fresh
            return status
          } catch {
            await delay(180)
          }
        }
        void close(fresh)
        return 'disconnected'
      }
      const session = active
      if (!session) {
        return 'disconnected'
      }
      if (command.op === 'connect' || command.op === 'status') {
        try {
          return await send(session, { op: 'status' }, valid)
        } catch {
          revoke()
          return 'disconnected'
        }
      }
      if (command.op === 'open') {
        const state = await send(session, { op: 'status' }, valid)
        if (!valid()) {
          return 'unavailable'
        }
        if (state !== 'closed' && state !== 'collapsed') {
          return state
        }
        await options.open(valid)
        for (let i = 0; i < 18; i++) {
          await delay(350)
          if (!valid()) {
            return 'unavailable'
          }
          const state = await send(session, { op: 'mute', request: command.request }, valid)
          if (!['closed', 'collapsed', 'no-mic', 'unknown-mic'].includes(state)) {
            return state
          }
        }
        return 'unknown'
      }
      return await send(session, command, valid)
    } catch {
      return command.op === 'connect' ? 'disconnected' : 'unknown'
    } finally {
      busy = false
    }
  }
  return { call, revoke }
}
