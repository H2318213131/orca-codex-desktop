import { randomUUID } from 'node:crypto'
import { createOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { unavailable } from './local-codex-files'
import { directory, settings, uuid, verify } from './local-codex-verified'
import { isCodexArchived } from './local-codex-layout'
import type { Call } from './local-codex-connection'
import { desktopWake, forgetDesktopCoordinator } from './local-codex-mail'

export type DesktopBinding = Readonly<{ session: string; thread: string; cwd: string }>

// Grants live only in this desktop process. Re-enabling always mints a new address.
export function createCodexCollaboration(config = settings, archived = isCodexArchived) {
  const active = new Map<string, DesktopBinding>()
  const opening = new Map<string, symbol>()
  const byThread = (thread: string) => [...active.values()].find((row) => row.thread === thread)
  function revoke(thread: string) {
    opening.delete(thread)
    const row = byThread(thread)
    if (row) {
      active.delete(row.session)
      forgetDesktopCoordinator(row.session)
    }
  }
  function check(binding: DesktopBinding) {
    if (active.get(binding.session) !== binding) {
      throw unavailable()
    }
  }
  async function inspect(thread: string, call: Call, home: string) {
    const result = await verify(home, thread, call)
    const cwd = directory(result.thread?.cwd)
    if (!cwd || (await archived(thread))) {
      throw unavailable()
    }
    return { ...result, cwd }
  }
  async function set(thread: string, enabled?: boolean) {
    if (typeof thread !== 'string' || !uuid.test(thread)) {
      throw unavailable()
    }
    if (enabled === undefined) {
      return byThread(thread)?.session ?? null
    }
    if (enabled === false) {
      revoke(thread)
      return null
    }
    if (enabled !== true || opening.has(thread)) {
      throw unavailable()
    }
    const token = Symbol()
    opening.set(thread, token)
    try {
      const cfg = config()
      const peer = await cfg.connect()
      try {
        const { cwd } = await inspect(thread, peer.call, cfg.home)
        if (opening.get(thread) !== token) {
          throw unavailable()
        }
        const old = byThread(thread)
        if (old) {
          if (old.cwd !== cwd) {
            throw unavailable()
          }
          return old.session
        }
        const session = createOrcaSessionId(() => `desktop-codex-${randomUUID()}`)
        active.set(session, { session, thread, cwd })
        return session
      } finally {
        peer.close()
      }
    } finally {
      if (opening.get(thread) === token) {
        opening.delete(thread)
      }
    }
  }
  async function read<T>(
    binding: DesktopBinding,
    fn: (call: Call, info: Awaited<ReturnType<typeof inspect>>) => Promise<T>
  ) {
    check(binding)
    const cfg = config()
    const peer = await cfg.connect()
    try {
      const info = await inspect(binding.thread, peer.call, cfg.home)
      if (info.cwd !== binding.cwd) {
        throw unavailable()
      }
      check(binding)
      const result = await fn(peer.call, info)
      check(binding)
      return result
    } finally {
      peer.close()
    }
  }
  return {
    wake(thread: string, session: string, enabled?: boolean) {
      if (active.get(session)?.thread !== thread || !active.has(session)) {
        throw unavailable()
      }
      return desktopWake(session, enabled)
    },
    set,
    revoke,
    check,
    read,
    list: () => [...active.values()],
    get: (id: string) => active.get(id)
  }
}

export const codexCollaboration = createCodexCollaboration()
