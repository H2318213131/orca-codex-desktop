import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/orca-session-address-prefix'

export function desktopAgentId(input: string) {
  const id = input.startsWith(ORCA_SESSION_ADDRESS_PREFIX)
    ? input.slice(ORCA_SESSION_ADDRESS_PREFIX.length)
    : input
  return /^desktop-codex-[a-f0-9-]{36}$/.test(id) ? id : undefined
}
