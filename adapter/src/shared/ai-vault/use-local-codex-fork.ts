import { useEffect, useMemo, useRef, useState } from 'react'
import type { LocalCodexPage, LocalCodexThread } from './contracts/local-codex-history'
import { actionError, type Manage } from './contracts/local-codex-actions'
import { nativeChatRowOffersFork } from '../native-chat/transcript/turns/native-chat-fork-offer'

export function sideChatThread(
  parent: LocalCodexThread,
  id: string,
  zh: boolean,
  title?: string
): LocalCodexThread {
  return {
    id,
    group: parent.group,
    project: parent.project,
    workspace: parent.workspace,
    sideParent: parent.id,
    archived: false,
    updated: Date.now(),
    title: title || (zh ? '侧聊' : 'Side chat')
  }
}
type Choice = { choose: (newWorktree: boolean | null) => void }
export type ForkTools = {
  choice?: Choice
  forkLatest: () => void
  openSide: (id: string, title?: string) => void
}
const support = { kind: 'known', fork: 'checkpoint' } as const

export function useLocalCodexFork(
  id: string,
  page: LocalCodexPage | undefined,
  manage: Manage | undefined,
  open: (id: string, beside?: boolean, title?: string) => Promise<unknown>,
  notify: (message: string) => void,
  zh: boolean
) {
  const locked = useRef(false)
  const [choice, setChoice] = useState<Choice>()
  const waiting = useRef<Choice | undefined>(undefined)
  const available = !!manage && !!page && page.presentation?.modelStatus !== 'restricted'
  const alive = useRef(false)
  const [pendingItemId, setPending] = useState<string | null>(null)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      waiting.current?.choose(null)
    }
  }, [id, available])
  const messages = page?.messages
  const unfinished = page?.activity.state === 'done' ? undefined : page?.latestTurnId
  const forkableItemIds = useMemo(() => {
    const replies = (messages ?? []).filter(
      (m) =>
        m.role === 'assistant' &&
        (!unfinished || !m.id.startsWith(`${unfinished}/`)) &&
        m.blocks.some((b) => b.type === 'text' && b.text.trim())
    )
    const inventory = {
      support,
      contextFloorSequence: 0,
      forkableItemIds: new Set(replies.map((m) => m.id))
    }
    return new Set(
      replies
        .filter((message) =>
          nativeChatRowOffersFork(
            { message, inSubagentSection: false, turnWorking: false, inLatestTurn: false },
            inventory
          )
        )
        .map((m) => m.id)
    )
  }, [messages, unfinished])
  if (!manage || !page?.latestTurnId || !available) {
    return null
  }
  const latestTurn = page.latestTurnId
  const submit = async (itemId: string, latest = false, question?: string) => {
    const side = question !== undefined
    if (locked.current || (!side && !latest && !forkableItemIds.has(itemId))) {
      return
    }
    const turnId = latest ? latestTurn : itemId.split('/')[0]!
    locked.current = true
    setPending(itemId)
    let uncertain = false
    try {
      let newWorktree = false
      if (!side) {
        const options = await manage({ kind: 'forkOptions', id })
        if (!alive.current) {
          return
        }
        if (options.status !== 'ok') {
          notify(actionError(options.status, zh))
          return
        }
        if (options.canCreateWorktree) {
          const selected = await new Promise<boolean | null>((resolve) => {
            const prompt: Choice = {
              choose: (value) => {
                if (waiting.current !== prompt) {
                  return
                }
                waiting.current = undefined
                setChoice(undefined)
                resolve(value)
              }
            }
            waiting.current = prompt
            setChoice(prompt)
          })
          if (selected === null || !alive.current) {
            return
          }
          newWorktree = selected
        }
      }
      uncertain = true
      const result = await manage(
        side
          ? { kind: 'sideChat', id, question }
          : { kind: 'fork', id, turnId, latest, ...(newWorktree ? { newWorktree: true } : {}) }
      )
      uncertain = result.status === 'unknown' || result.sideDelivery === 'unconfirmed'
      if (result.status !== 'ok' || !result.threadId) {
        if (!alive.current) {
          return
        }
        notify(
          side && result.status === 'unavailable'
            ? zh
              ? '当前 Codex Desktop 无法创建原生侧聊，已保留输入。'
              : 'Native side chat unavailable. Your draft was kept.'
            : actionError(result.status, zh)
        )
        return
      }
      if (
        side &&
        (result.sideDelivery === 'failed' || (question && result.sideDelivery !== 'sent'))
      ) {
        if (alive.current) {
          notify(
            zh
              ? '侧聊已创建，提问未确认。请先检查侧聊，原输入已保留。'
              : 'Side chat created. Check it before retrying. Your draft was kept.'
          )
        }
        return
      }
      let opened = alive.current && (await open(result.threadId, side).catch(() => false))
      if (!opened && alive.current) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        opened = alive.current && (await open(result.threadId, side).catch(() => false))
      }
      if (!opened && alive.current) {
        notify(zh ? '分支已创建，请在项目列表中查看' : 'Fork created. Check the project list.')
      }
      return result.threadId
    } catch {
      if (alive.current) {
        notify(actionError(uncertain ? 'unknown' : 'unavailable', zh))
      }
      return undefined
    } finally {
      if (!uncertain) {
        locked.current = false
        if (alive.current) {
          setPending(null)
        }
      }
    }
  }
  const forkLatest = () => {
    if (locked.current) {
      return 'pending' as const
    }
    void submit(latestTurn, true)
    return 'started' as const
  }
  const sideChat = async (question: string) => !!(await submit(latestTurn, false, question))
  const openSide = (target: string, title?: string) => {
    void open(target, true, title)
  }
  return { support, forkableItemIds, pendingItemId, submit, forkLatest, sideChat, choice, openSide }
}
