// Pin the native CLI to Open-Orca.ps1's isolated profile, without borrowing a chat identity.
const { existsSync } = require('node:fs')
const { resolve } = require('node:path')
const profile = resolve(__dirname, '../.runtime/desktop/profile')
const cli = resolve(__dirname, '../orca/out/cli/index.js')
const args = process.argv.slice(2)

function refuse(message) {
  console.error(message)
  process.exit(1)
}

if (!existsSync(profile) || !existsSync(cli)) {
  refuse('This checkout needs a built Orca CLI and an initialized desktop profile.')
}
if (process.env.ORCA_ENVIRONMENT || process.env.ORCA_REMOTE_PAIRING || process.env.ORCA_PAIRING_CODE) {
  refuse('Inherited remote selection. Use a local shell and select the host explicitly.')
}
const command = args.slice(0, 2).join(' ')
if (args[0] === 'orchestration') {
  if (!process.env.CODEX_THREAD_ID || !process.env.CODEX_TOOL_CALL_ID ||
      process.env.ORCA_AGENT_SESSION_ID || process.env.ORCA_TERMINAL_HANDLE ||
      process.env.ORCA_AGENT_SESSION_TOOL_TOKEN || process.env.ORCA_AGENT_LAUNCH_TOKEN ||
      process.env.ORCA_BOT_TOOLS_TOKEN || process.env.SSH_CONNECTION || process.env.WSL_DISTRO_NAME) {
    refuse('Run orchestration directly from an enabled local Codex Desktop chat.')
  }
  if (args.some((arg,i) => /^--(?:from|terminal|pairing-code|takeover-legacy)(?:=|$)/.test(arg) ||
      (arg === '--environment' && args[i+1] !== 'local') ||
      (arg.startsWith('--environment=') && arg !== '--environment=local'))) {
    refuse('Use this chat as caller and --on for remote worker placement.')
  }
  if (args[1] === 'worker-start' && !args.some((arg,i)=>arg==='--agent=claude' || (arg==='--agent' && args[i+1]==='claude'))) {
    refuse('Start a supervised Claude worker with --agent claude.')
  }
  process.env.ORCA_AGENT_SESSION_ID = 'desktop-codex-current'
  if (!args.some(arg => arg === '--environment' || arg.startsWith('--environment='))) {
    args.push('--environment', 'local')
  }
} else if (args[0] !== 'status' && ![
  'host list', 'project setups', 'worktree list', 'worktree show', 'skills get',
  'agent installed', 'agent list', 'agent show', 'agent read', 'agent send', 'agent wait',
  'agent launch'
].includes(command)) {
  refuse('Use status, host list, project setups, worktree list/show, skills get or agent commands.')
}
if (command === 'agent launch') {
  if (args.some(arg => /^--(?:agent|surface|prompt|focus)(?:=|$)/.test(arg)) ||
      !args.includes('--worktree') || !args.includes('--model')) {
    refuse('Specify --worktree and --model. This launcher only opens an empty Claude chat.')
  }
  args.push('--agent', 'claude', '--surface', 'chat')
}
process.env.ORCA_USER_DATA_PATH = profile
process.env.ORCA_DEV_USER_DATA_PATH = profile
process.env.ORCA_BACKGROUND_LAUNCH = '1'
require(cli).main(args, process.cwd()).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
