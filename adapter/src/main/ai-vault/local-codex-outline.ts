import { originalChunk, imageProject } from './local-codex-previews'
import type { CatalogReader } from './local-codex-catalog'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import {
  nativeChatUserMessagePreview,
  truncateOutlinePreview,
  AGENT_SESSION_OUTLINE_PREVIEW_MAX_CHARS
} from '../../shared/agent-session/view/messages/agent-session-conversation-outline'
import type { CodexHistoryWindow } from '../../shared/ai-vault/contracts/local-codex-history'
import type { DesktopPeer } from './local-codex-connection'
import { projectPage } from './local-codex-native-page'
import { directory, uuid, desktopSide, verify } from './local-codex-verified'
import { unavailable } from './local-codex-files'
import { asRecord } from './parsing/session-record-fields'

type Row = { id: string; project: string; updated: number }
export function historyWindows(
  config: () => { home: string; connect: () => Promise<DesktopPeer> },
  catalog: CatalogReader,
  check: (row: Row, raw: unknown) => unknown
) {
  const instance = randomUUID()
  const cursors = new Map<number, { id: string; cursor: string }>()
  function remember(id: string, value: unknown, revision: string) {
    if (typeof value !== 'string' || !value) {
      return null
    }
    for (const [before, entry] of cursors) {
      if (entry.id === id && entry.cursor === value) {
        return { before, revision }
      }
    }
    let before = randomInt(1, 2147483647)
    while (cursors.has(before)) {
      before = randomInt(1, 2147483647)
    }
    cursors.set(before, { id, cursor: value })
    if (cursors.size > 4096) {
      cursors.delete(cursors.keys().next().value!)
    }
    return { before, revision }
  }

  async function historyWindow(id: string, before?: number): Promise<CodexHistoryWindow> {
    if (typeof id !== 'string' || !uuid.test(id)) {
      throw unavailable()
    }
    const cfg = config()
    if (desktopSide(cfg.home, id)) {
      const peer = await cfg.connect()
      try {
        await verify(cfg.home, id, peer.call)
        return { scope: '', entries: [], before: null }
      } finally {
        peer.close()
      }
    }
    const entry = before === undefined ? undefined : cursors.get(before)
    if (before !== undefined && entry?.id !== id) {
      throw unavailable()
    }
    const row = (await catalog(cfg.home))?.rows.find((t) => t.id === id)
    if (!row) {
      throw unavailable()
    }
    const peer = await cfg.connect()
    try {
      check(row, (await peer.call('thread/read', { threadId: id, includeTurns: false })).thread)
      const scope = createHash('sha256')
        .update(JSON.stringify([instance, cfg.home, id, directory(row.project)]))
        .digest('hex')
      if (!entry) {
        return { scope, entries: [], before: null }
      }
      const result = await peer.call('historyOutline', { threadId: id, cursor: entry.cursor })
      if (
        !Array.isArray(result.data) ||
        !(await catalog(cfg.home))?.rows.some(
          (r) => r.id === id && directory(r.project) === directory(row.project)
        )
      ) {
        throw unavailable()
      }
      const messages = projectPage(result, { state: 'idle' }, null).page.messages
      const previews = new Map(
        messages
          .filter((m) => m.role === 'user' && !m.from && !m.orcaNotice && !m.stoppedBeforeStart)
          .map((m) => [m.id, nativeChatUserMessagePreview(m).text])
      )
      const entries: CodexHistoryWindow['entries'] = []
      for (const raw of result.data.toReversed()) {
        const r = asRecord(raw),
          item = asRecord(r?.item)
        if (typeof r?.turnId !== 'string' || typeof item?.id !== 'string') {
          continue
        }
        const key = `${r.turnId}/${item.id}`,
          hasImages = r.hasImages === true
        const text = previews.get(key)
        if (text === undefined && !hasImages) {
          continue
        }
        entries.push({
          id: key,
          text: truncateOutlinePreview(text ?? '', AGENT_SESSION_OUTLINE_PREVIEW_MAX_CHARS),
          hasImages,
          slotIndex: null,
          timestamp: null
        })
      }
      const next = remember(id, result.nextCursor, scope)?.before ?? null
      return { scope, entries, before: next === before ? null : next }
    } finally {
      peer.close()
    }
  }
  async function image(id: string, key: string, offset: number) {
    if (typeof id !== 'string' || !uuid.test(id) || typeof key !== 'string') {
      throw unavailable()
    }
    const cfg = config()
    const side = desktopSide(cfg.home, id)
    const owner = side?.parent ?? id
    const index = await catalog(cfg.home)
    const row = index?.rows.find((t) => t.id === owner)
    if (!row) {
      throw unavailable()
    }
    const peer = await cfg.connect()
    try {
      if (side) {
        await verify(cfg.home, id, peer.call)
      } else {
        check(row, (await peer.call('thread/read', { threadId: id, includeTurns: false })).thread)
      }
      const chunk = await originalChunk(
        peer.call,
        id,
        row.project,
        key,
        offset,
        async (afterRead) =>
          imageProject(afterRead ? await catalog(cfg.home) : index, owner, row.project, peer.call)
      )
      if (
        (side && desktopSide(cfg.home, id) !== side) ||
        !(await catalog(cfg.home))?.rows.some(
          (r) => r.id === owner && directory(r.project) === directory(row.project)
        )
      ) {
        throw unavailable()
      }
      return chunk
    } finally {
      peer.close()
    }
  }
  return { cursors, remember, historyWindow, image }
}
