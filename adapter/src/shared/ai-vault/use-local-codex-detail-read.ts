import { useState, useEffect, useRef } from 'react'
import { readProjectDocument } from './local-codex-document'
import type { DesktopResult, Manage } from './contracts/local-codex-actions'
import type { NativeChatTurnDiffFile } from '../native-chat/tools/native-chat-turn-diffs'
export type Screen =
  | { kind: 'home' | 'changes' | 'fork' | 'usage' }
  | { kind: 'tasks' }
  | { kind: 'sideChats' }
  | { kind: 'files'; path: string; query: string }
  | { kind: 'preview'; path: string; line: number }
  | { kind: 'patch'; file: NativeChatTurnDiffFile }
  | { kind: 'command'; id: string; name: string }
  | { kind: 'worker'; childId: string }
  | { kind: 'confirm'; turnId: string; latest: boolean; label: string }

export function useDetailRead(id: string, current: Screen | undefined, manage: Manage | undefined) {
  const allowed = !!manage
  const [result, setResult] = useState<{ screen: Screen; value: DesktopResult }>()
  const api = useRef(manage)
  useEffect(() => {
    api.current = manage
  }, [manage])

  const requesting =
    current?.kind === 'files' ||
    current?.kind === 'preview' ||
    current?.kind === 'worker' ||
    current?.kind === 'sideChats' ||
    current?.kind === 'tasks'
  if (result && (result.screen !== current || !allowed)) {
    setResult(undefined)
  }
  useEffect(() => {
    if (!current || !requesting || !allowed) {
      return
    }
    let active = true
    let previous: DesktopResult | undefined
    let refresh: ReturnType<typeof setTimeout> | undefined
    const read = () => {
      const action =
        current.kind === 'tasks'
          ? { kind: 'worker' as const, id }
          : current.kind === 'preview'
            ? { kind: current.kind, id, path: current.path }
            : { ...current, id }
      const manageNow = api.current
      if (!manageNow) {
        return
      }
      const response =
        action.kind === 'preview'
          ? readProjectDocument(manageNow, id, action.path, () => active, previous)
          : manageNow(action)
      void response
        .catch(() => ({ status: 'unavailable' as const }))
        .then((value) => {
          if (active) {
            previous = value
            setResult({ screen: current, value })
            if (current.kind !== 'files' && current.kind !== 'sideChats') {
              refresh = setTimeout(read, current.kind === 'preview' ? 30000 : 8000)
            }
          }
        })
    }
    const timer = setTimeout(read, current.kind === 'files' && current.query ? 220 : 0)
    return () => {
      active = false
      clearTimeout(timer)
      clearTimeout(refresh)
    }
  }, [current, id, allowed, requesting])
  const value = current && result?.screen === current ? result.value : undefined

  return { value, requesting }
}
