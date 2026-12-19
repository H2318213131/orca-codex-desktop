import { createHash } from 'node:crypto'
import { unhandledCodexCommand } from '../../shared/ai-vault/local-codex-commands'
import { mkdir, readFile, realpath, stat, writeFile, appendFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import {
  desktopResult,
  type DesktopAction,
  type DesktopResult
} from '../../shared/ai-vault/contracts/local-codex-actions'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../shared/agent-session/agent-session-attachments'
import { CLIPBOARD_IMAGE_MAX_BASE64_CHARS } from '../../shared/clipboard/clipboard-image'
import { directory, settings } from './local-codex-verified'
import type { Call } from './local-codex-connection'

type Action = Extract<
  DesktopAction,
  { kind: 'addProject' | 'projectModels' | 'createChat' | 'chatModels' | 'createProjectlessChat' }
>
const projects = lazyZodSchema(() =>
  z.object({
    status: z.literal('ok'),
    rows: z.array(
      z.object({ id: z.string(), rootPaths: z.array(z.string()), revision: z.string().optional() })
    )
  })
)
const pending = new Set<string>()
async function folder(path: string) {
  if (!isAbsolute(path) || !directory(path) || !(await stat(path)).isDirectory()) {
    throw new Error('Invalid project directory')
  }
  return realpath(path)
}
async function options(call: Call) {
  const { models } = await call('modelOptions', {})
  return desktopResult.parse({ status: 'ok', models })
}
async function createOnce(
  call: Call,
  receipts: string,
  action: Extract<Action, { kind: 'createChat' | 'createProjectlessChat' }>,
  root?: string
): Promise<DesktopResult> {
  const { text, images, selection } = action
  if (
    (!text.trim() && !images.length) ||
    unhandledCodexCommand(text) ||
    text.includes('\0') ||
    Buffer.byteLength(text) > 131072 ||
    images.length > AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT ||
    images.reduce((sum, url) => sum + url.length, 0) > CLIPBOARD_IMAGE_MAX_BASE64_CHARS ||
    images.some((url) => !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(url))
  ) {
    return { status: 'unavailable' }
  }
  if (selection) {
    const model = (await options(call)).models?.find((m) => m.model === selection.model)
    if (!model || (selection.effort !== null && !model.efforts.includes(selection.effort))) {
      return { status: 'stale' }
    }
  }
  const file = join(receipts, `create-${action.request}`)
  const hash = createHash('sha256').update(JSON.stringify(action)).digest('hex')
  await mkdir(receipts, { recursive: true })
  try {
    await writeFile(file, hash, { flag: 'wx', mode: 0o600 })
  } catch {
    const [prior, result] = (await readFile(file, 'utf8')).split('\n')
    if (prior !== hash) {
      return { status: 'stale' }
    }
    return result ? desktopResult.parse(JSON.parse(result)) : { status: 'unknown' }
  }
  try {
    const result = desktopResult.parse(await call('createChat', { ...action, root }))
    if (result.status === 'ok' && !result.threadId) {
      return { status: 'unknown' }
    }
    await appendFile(file, `\n${JSON.stringify(result)}`)
    return result
  } catch {
    return { status: 'unknown' }
  }
}
export async function manageProject(action: Action, config = settings): Promise<DesktopResult> {
  const key = 'id' in action ? action.kind + action.id : action.kind
  if (pending.has(key)) {
    return { status: 'unknown' }
  }
  pending.add(key)
  let attempted = false
  try {
    const cfg = config(),
      peer = await cfg.connect()
    try {
      if (action.kind === 'chatModels') {
        return await options(peer.call)
      }
      if (action.kind === 'createProjectlessChat') {
        return await createOnce(peer.call, cfg.receipts, action)
      }
      const { rows } = projects.parse(await peer.call('projects', {}))
      if (action.kind === 'addProject') {
        const root = await folder(action.root)
        for (const row of rows) {
          for (const path of row.rootPaths) {
            if (
              directory(path) === directory(root) ||
              directory(await realpath(path).catch(() => '')) === directory(root)
            ) {
              return { status: 'ok', projectId: row.id, existing: true }
            }
          }
        }
        attempted = true
        return desktopResult.parse(await peer.call('addProject', { name: action.name, root }))
      }
      const target = rows.find((row) => row.id === action.id)
      if (!target?.rootPaths[0] || target.revision !== action.revision) {
        return { status: 'stale' }
      }
      await folder(target.rootPaths[0])
      if (action.kind === 'projectModels') {
        return await options(peer.call)
      }
      return await createOnce(peer.call, cfg.receipts, action, target.rootPaths[0])
    } finally {
      peer.close()
    }
  } catch {
    return { status: attempted ? 'unknown' : 'unavailable' }
  } finally {
    pending.delete(key)
  }
}
