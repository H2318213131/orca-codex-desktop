import {
  composeWorktreeHostIdentity,
  getExecutionHostIdFromWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from './host-qualified-identity'

export const SSH_ACTIVE_PREFIX = 'orca-ssh-active:'

export function sshActiveKey(hostId: `runtime:${string}`, id: string): string {
  return SSH_ACTIVE_PREFIX + composeWorktreeHostIdentity(hostId, id)
}

export function parseSshActiveKey(key: string) {
  if (!key.startsWith(SSH_ACTIVE_PREFIX)) {
    return null
  }
  const identity = key.slice(SSH_ACTIVE_PREFIX.length)
  const hostId = getExecutionHostIdFromWorktreeHostIdentity(identity)
  const id = getWorktreeIdFromHostIdentity(identity)
  return hostId?.startsWith('runtime:') && id ? { hostId, id } : null
}
