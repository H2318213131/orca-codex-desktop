import { checkpoint, canAppend, type Position } from './local-codex-append'
import { updatePresentation } from './local-codex-presentation'
import { observeQuestions, type PendingQuestions } from './local-codex-question-history'
import {
  recordDelivery,
  appendLocalMessage,
  messageBytes,
  page,
  type Window
} from './local-codex-message'
import { createLocalList } from './local-codex-list'
import { savedActivity, savedEvent, unknownActivity } from './local-codex-activity'
import { desktopThreadIds } from './local-codex-catalog'
import { asRecord } from './parsing/session-record-fields'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import type {
  LocalCodexHistoryApi,
  LocalCodexPage
} from '../../shared/ai-vault/contracts/local-codex-history'
import { decodeCodexTranscriptLine } from '../native-chat/transcript-decoding/transcript-line-decoders-codex'
import { readCodexLocalHistory } from '../native-chat/transcript-history/codex/codex-local-history'

import { join } from 'node:path'
import {
  type FileEntry,
  unavailable,
  localHistoryRoot,
  regular,
  checkRevision,
  retryGrowingTranscript,
  discover,
  check,
  header
} from './local-codex-files'

export function createLocalCodexHistory(
  home = process.env.ORCA_LOCAL_CODEX_HISTORY_HOME ||
    process.env.CODEX_HOME ||
    join(homedir(), '.codex'),
  allowCatalogRead = process.env.ORCA_LOCAL_CODEX_CATALOG_READ === '1'
): LocalCodexHistoryApi & {
  desktopUrl: (id: string) => Promise<string>
  questionState: (
    id: string
  ) => Promise<{ activity: LocalCodexPage['activity']; questions: PendingQuestions }>
} {
  let recent: Window | undefined
  let catalog: { root: string; files: Map<string, FileEntry> } | undefined
  const list = createLocalList(allowCatalogRead)
  return {
    async questionState(id) {
      const current = await this.read(id)
      if (recent?.id !== id || recent.revision !== current.revision) {
        throw unavailable()
      }
      return { activity: current.activity, questions: recent.questions }
    },
    async desktopUrl(id: string) {
      if (
        typeof id !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
        !(await desktopThreadIds(await localHistoryRoot(home)))?.has(id)
      ) {
        throw unavailable()
      }
      return `codex://threads/${id}`
    },
    async list() {
      const root = await localHistoryRoot(home)
      const scan = await discover(root)
      catalog = { root, files: scan.files }
      const result = await list(root, scan)
      const opened = recent
      if (opened?.root === root) {
        const file = scan.files.get(opened.id)
        const row = result.threads.find((item) => item.id === opened.id)
        if (row && !row.access && file && opened.files.get(file.path) === file.revision) {
          row.activity = savedActivity(opened.evidence)
        }
      }
      return result
    },
    async sync(id, revision) {
      const current = await retryGrowingTranscript(() => this.read(id))
      return current.revision === revision
        ? { activity: current.activity }
        : { activity: current.activity, page: current }
    },
    async read(id, cursor) {
      if (
        typeof id !== 'string' ||
        (cursor !== undefined &&
          (!cursor ||
            !Number.isSafeInteger(cursor.before) ||
            cursor.before < 1 ||
            typeof cursor.revision !== 'string'))
      ) {
        throw unavailable()
      }
      const root = await localHistoryRoot(home)
      const currentIds = allowCatalogRead ? await desktopThreadIds(root) : null
      const allowed = currentIds?.has(id) ? currentIds : undefined
      const scope = allowed ? JSON.stringify([...allowed].sort()) : ''
      const previous = recent?.root === root && recent.scope === scope ? recent : undefined
      if (!previous) {
        recent = undefined
      }
      if (previous?.id === id) {
        const end = cursor?.before ?? previous.end
        if (
          (!cursor || cursor.revision === previous.revision) &&
          end <= previous.end &&
          end > previous.end - previous.messages.length
        ) {
          const valid = await Promise.all(
            [...previous.files].map(
              async ([path, revision]) =>
                (await regular(path).catch(() => null))?.revision === revision
            )
          )
          if (valid.every(Boolean)) {
            return page(previous, end)
          }
        }
      }
      const files =
        catalog?.root === root && catalog.files.has(id)
          ? catalog.files
          : (await discover(root)).files
      const used = new Map<string, string>()
      async function source(key: string) {
        const file = files.get(key.toLowerCase())
        if (!file || used.size >= 128) {
          throw unavailable()
        }
        const meta = await header(file)
        if (key === id && (meta.owner !== id || (currentIds && !allowed && !file.archived))) {
          throw unavailable()
        }
        if ((meta.restricted || allowed) && !allowed?.has(meta.owner)) {
          throw unavailable()
        }
        const current = await regular(file.path)
        used.set(file.path, current.revision)
        return file.path
      }
      const path = await source(id)
      const prior =
        !cursor &&
        previous?.id === id &&
        previous.checkpoint &&
        !previous.partial &&
        (await canAppend(path, previous.checkpoint, previous.files))
          ? previous
          : undefined
      if (prior) {
        for (const [parent, revision] of prior.files) {
          if (parent !== path) {
            used.set(parent, revision)
          }
        }
      }
      const messages: LocalCodexPage['messages'] = prior ? [...prior.messages] : []
      let position: Position | undefined
      let count = prior?.end ?? 0,
        bytes = messages.reduce((n, m) => n + messageBytes(m), 0),
        partial = false
      let legacyKind: string | undefined
      let acknowledgement = false
      let last = prior?.last
      let ownerUser: unknown, ownerAccount: unknown
      let evidence: ReturnType<typeof savedEvent> = prior?.evidence ?? unknownActivity
      const deliveries: Window['deliveries'] = new Map(prior?.deliveries)
      const presentation = { ...prior?.presentation }
      const questions: PendingQuestions = new Map(prior?.questions)
      await readCodexLocalHistory({
        filePath: path,
        localSource: {
          continuation: prior?.checkpoint,
          checkpoint(offset, ordinal) {
            position = { offset, ordinal }
          },
          async resolve(key) {
            if (!allowed) {
              return source(key)
            }
            try {
              return await source(key)
            } catch {
              // Keep the selected conversation readable without importing an unavailable parent.
              partial = true
              return null
            }
          },
          validate(path, metadata) {
            const meta = check(path, metadata, allowed)
            if (
              (ownerUser && meta.creator_user_id && ownerUser !== meta.creator_user_id) ||
              (ownerAccount && meta.creator_account_id && ownerAccount !== meta.creator_account_id)
            ) {
              throw unavailable()
            }
            ownerUser ||= meta.creator_user_id
            ownerAccount ||= meta.creator_account_id
          }
        },
        visitRecord({ record, paginated, selected }) {
          acknowledgement = selected && observeQuestions(questions, record) === 'acknowledgement'
          if (selected) {
            evidence = savedEvent(evidence, record)
            updatePresentation(presentation, record)
          }
          if (!record) {
            partial = true
          }
          const payload = asRecord(record?.payload)
          if (selected && record?.type === 'event_msg' && payload) {
            recordDelivery(deliveries, id, payload)
          }
          if (payload?.type === 'thread_rolled_back') {
            throw unavailable()
          }
          legacyKind =
            !paginated &&
            (payload?.type === 'user_message' ||
              payload?.type === 'agent_message' ||
              payload?.type === 'message')
              ? String(record?.type)
              : undefined
        },
        visit(line, fallback) {
          if (acknowledgement) {
            return
          }
          const message = decodeCodexTranscriptLine(line, fallback, { historyImport: true })
          if (!message || message.role === 'reasoning') {
            return
          }
          const body = legacyKind
            ? message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n')
            : ''
          if (
            legacyKind &&
            last &&
            last.kind !== legacyKind &&
            last.role === message.role &&
            last.body === body
          ) {
            last = undefined
            return
          }
          last = legacyKind ? { kind: legacyKind, role: message.role, body } : undefined
          if (count++ >= (cursor?.before ?? Infinity)) {
            return
          }
          const display = appendLocalMessage(messages, message, fallback, bytes, count)
          partial ||= display.partial
          bytes = display.bytes
        }
      })
      if (allowed) {
        const latest = await desktopThreadIds(root)
        if (!latest || JSON.stringify([...latest].sort()) !== scope) {
          throw unavailable()
        }
      }
      const next = position && !cursor ? await checkpoint(path, position) : undefined
      const hash = createHash('sha256').update(scope)
      for (const [path, revision] of used) {
        checkRevision(revision, (await regular(path)).revision)
        hash.update(revision)
      }
      const revision = hash.digest('hex')
      if (cursor && (cursor.revision !== revision || cursor.before > count)) {
        throw unavailable()
      }
      const window = {
        presentation,
        questions,
        deliveries,
        checkpoint: next,
        appendedFrom: prior?.revision,
        last,
        evidence,
        scope,
        root,
        id,
        files: used,
        revision,
        end: cursor?.before ?? count,
        messages,
        partial
      }
      if (!cursor) {
        recent = window
      }
      return page(window, window.end)
    }
  }
}
