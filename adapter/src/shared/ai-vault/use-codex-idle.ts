import { useEffect, useRef, useState } from 'react'
import { compactRule, defaultRule, type CompactRule } from './local-codex-auto'
import type { Manage } from './contracts/local-codex-actions'

export function useCodexPresence(
  id: string,
  manage: Manage | undefined,
  draft: boolean,
  turn?: string
) {
  const api = useRef(manage)
  const active = !!manage
  useEffect(() => {
    api.current = manage
  }, [manage])
  useEffect(() => {
    if (!active || typeof document === 'undefined' || id.startsWith('draft:')) {
      return
    }
    let last = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const send = () => {
      last = Date.now()
      void api.current?.({ kind: 'autoPresence', id, draft, turn }).catch(() => undefined)
    }
    const touch = () => {
      if (timer) {
        clearTimeout(timer)
      }
      if (Date.now() - last > 500) {
        send()
      } else {
        timer = setTimeout(send, 500)
      }
    }
    send()
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']
    for (const event of events) {
      document.addEventListener(event, touch, { capture: true, passive: true })
    }
    return () => {
      if (timer) {
        clearTimeout(timer)
      }
      for (const event of events) {
        document.removeEventListener(event, touch, true)
      }
      send()
    }
  }, [id, active, draft, turn])
}

export function useIdlePreferences(id: string, manage: Manage, zh: boolean) {
  const [prefs, setPrefs] = useState<{ global: CompactRule; override: CompactRule | null }>()
  const [scope, setScope] = useState<'chat' | 'global'>('chat')
  const [mode, setMode] = useState<'inherit' | 'on' | 'off'>('inherit')
  const [unit, setUnit] = useState<CompactRule['unit']>('percent')
  const [amount, setAmount] = useState('')
  const [seconds, setSeconds] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [saved, setSaved] = useState(false)
  const api = useRef(manage)
  useEffect(() => {
    api.current = manage
  }, [manage])
  function reset(value: NonNullable<typeof prefs>, target: typeof scope) {
    setPrefs(value)
    setScope(target)
    const r = target === 'global' ? value.global : value.override
    setMode(!r ? 'inherit' : r.enabled ? 'on' : 'off')
    const base = r ?? value.global
    setAmount(String(base.threshold))
    setUnit(base.unit)
    setSeconds(String(base.seconds))
    setSaved(false)
  }
  useEffect(() => {
    let live = true
    void api
      .current({ kind: 'autoCompact', id })
      .then((r) => {
        if (!live) {
          return
        }
        if (r.preferences) {
          reset(r.preferences, 'chat')
        } else {
          setError(true)
        }
      })
      .catch(() => {
        if (live) {
          setError(true)
        }
      })
    return () => {
      live = false
    }
  }, [id])
  const value = {
    enabled: mode === 'on',
    threshold: Number(amount),
    unit,
    seconds: Number(seconds)
  }
  const valid =
    mode !== 'on' ||
    (/^\d+$/.test(amount) && /^\d+$/.test(seconds) && compactRule.safeParse(value).success)
  const failure = zh ? '自动压缩设置不可用，请重试' : 'Could not load or save settings. Try again.'
  const title = zh ? '空闲自动压缩' : 'Auto-compact when idle'
  const scopes = [
    { value: 'chat', label: zh ? '当前会话' : 'This chat' },
    { value: 'global', label: zh ? '全局默认' : 'Global default' }
  ] as const
  const modes = [
    ...(scope === 'chat'
      ? [{ value: 'inherit' as const, label: zh ? '跟随全局' : 'Inherit' }]
      : []),
    { value: 'off' as const, label: zh ? '关闭' : 'Off' },
    { value: 'on' as const, label: zh ? '开启' : 'On' }
  ]
  const units = [
    { value: 'percent', label: zh ? '已用百分比' : 'Used %' },
    { value: 'tokens', label: 'Tokens' }
  ] as const
  const fields = [
    {
      label:
        unit === 'percent'
          ? zh
            ? '已用上下文 (%)'
            : 'Context used (%)'
          : zh
            ? '已用 Token 数'
            : 'Tokens used',
      text: amount,
      set: setAmount
    },
    { label: zh ? '空闲时间（秒）' : 'Idle time (seconds)', text: seconds, set: setSeconds }
  ]
  const info = zh
    ? '会话设置优先。仅在 Orca 打开过的会话中生效，运行、等待回复、有草稿或排队消息时跳过。压缩可能消耗额度。'
    : 'Chat settings take priority. Applies to chats opened in Orca. Skips active turns, questions, drafts and queues. Compaction may use quota.'
  async function save() {
    if (!prefs || !valid || busy) {
      return
    }
    const rule =
      mode === 'on'
        ? value
        : {
            ...(scope === 'chat' ? (prefs.override ?? prefs.global) : prefs.global),
            enabled: false
          }
    setBusy(true)
    setError(false)
    try {
      const result = await manage({
        kind: 'autoCompact',
        id,
        change:
          scope === 'global' ? { scope, rule } : { scope, rule: mode === 'inherit' ? null : rule }
      })
      if (!result.preferences) {
        throw new Error(failure)
      }
      reset(result.preferences, scope)
      setSaved(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const inherited = prefs?.global
  const summary =
    mode === 'inherit' && inherited
      ? inherited.enabled
        ? `${inherited.threshold}${inherited.unit === 'percent' ? '%' : ' tokens'} · ${inherited.seconds}s`
        : zh
          ? '全局已关闭'
          : 'Global default is off'
      : ''
  return {
    title,
    info,
    summary,
    ready: !!prefs,
    busy,
    save,
    valid,
    error: error
      ? failure
      : !valid
        ? zh
          ? '请输入正整数，百分比不能超过 100。'
          : 'Enter positive integers. Percent must be at most 100.'
        : '',
    saveLabel: saved ? (zh ? '已保存' : 'Saved') : zh ? '保存' : 'Save',
    groups: [
      {
        items: scopes,
        value: scope,
        select: (v: string) => {
          if (prefs) {
            reset(prefs, v === 'global' ? 'global' : 'chat')
          }
        }
      },
      {
        items: modes,
        value: mode,
        select: (v: string) => {
          setSaved(false)
          setMode(v === 'inherit' ? 'inherit' : v === 'off' ? 'off' : 'on')
        }
      },
      ...(mode === 'on'
        ? [
            {
              items: units,
              value: unit,
              select: (v: string) => {
                setSaved(false)
                setUnit(v === 'tokens' ? 'tokens' : 'percent')
                setAmount(String(v === 'tokens' ? 100000 : defaultRule.threshold))
              }
            }
          ]
        : [])
    ],
    fields:
      mode === 'on'
        ? fields.map((f) => ({
            ...f,
            set: (text: string) => {
              setSaved(false)
              f.set(text)
            }
          }))
        : []
  }
}
