import { createConnection } from 'node:net'
import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { setTimeout as delay } from 'node:timers/promises'
import type {
  DesktopAction,
  DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'

type Command = Extract<DesktopAction, { kind: 'skydive' }>['command']
let writing = false
const seen = new Set<string>()

function ask(session: string, command: Command): Promise<string> {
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
      const text = command.op === 'send' ? ` ${Buffer.from(command.text).toString('base64')}` : ''
      socket.write(`${command.op}${text}\n`)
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

export async function controlSkydive(command: Command): Promise<DesktopResult> {
  const session = process.env.ORCA_SKYDIVE_SESSION
  if (process.platform !== 'win32' || !session || !/^[a-f0-9]{32}$/.test(session)) {
    return { status: 'unavailable' }
  }
  if (writing) {
    return { status: 'busy' }
  }
  if (command.op !== 'status') {
    if (seen.has(command.request)) {
      return { status: 'stale' }
    }
    seen.add(command.request)
    if (seen.size > 512) {
      seen.delete(seen.values().next().value!)
    }
    writing = true
  }
  try {
    if (command.op === 'open') {
      const state = await ask(session, { op: 'status' })
      if (state !== 'closed' && state !== 'collapsed') {
        return { status: 'ok', text: state }
      }
      const host = getAppEnvironment()
      if (!host.openSkydive) {
        return { status: 'unavailable' }
      }
      await host.openSkydive()
      for (let i = 0; i < 18; i++) {
        await delay(350)
        const text = await ask(session, { op: 'mute', request: command.request })
        if (!['closed', 'collapsed', 'no-mic', 'unknown-mic'].includes(text)) {
          return { status: 'ok', text }
        }
      }
      return { status: 'unknown' }
    }
    return { status: 'ok', text: await ask(session, command) }
  } catch {
    return { status: command.op === 'status' ? 'unavailable' : 'unknown' }
  } finally {
    if (command.op !== 'status') {
      writing = false
    }
  }
}
