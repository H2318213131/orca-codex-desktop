import { afterEach, expect, it, vi } from 'vitest'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { claudeConfigDirEnvPatch, defaultClaudeConfigDir } from './claude-config-dir-pin'

afterEach(() => vi.unstubAllEnvs())
it.runIf(process.platform === 'win32')(
  'uses the original Claude system home without pinning a different login or moving the app home',
  () => {
    const isolated = homedir()
    const system = join(isolated, 'fixture-user')
    vi.stubEnv('ORCA_LOCAL_CLAUDE_USER_HOME', system)
    const env = { HOME: isolated, USERPROFILE: isolated }
    expect(defaultClaudeConfigDir(env)).toBe(join(system, '.claude'))
    expect(claudeConfigDirEnvPatch(join(system, '.claude'), { env })).toEqual({
      HOME: system,
      USERPROFILE: system
    })
    const other = join(isolated, 'managed')
    expect(claudeConfigDirEnvPatch(other, { env })).toEqual({ CLAUDE_CONFIG_DIR: other })
    expect(homedir()).toBe(isolated)
  }
)
it('leaves normal profiles alone without the launcher override', () => {
  vi.stubEnv('ORCA_LOCAL_CLAUDE_USER_HOME', undefined)
  expect(claudeConfigDirEnvPatch(join(homedir(), '.claude'), { env: {} })).toEqual({})
})
