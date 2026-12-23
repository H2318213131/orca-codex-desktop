import { useEffect, useRef, useState } from 'react'
import type { DesktopAction, Manage } from './contracts/local-codex-actions'
import { observeHistory } from './local-codex-observer'

type Command = Extract<DesktopAction, { kind: 'skydive' }>['command']
const labels: Record<string, [string, string]> = {
  closed: ['浮窗未打开', 'Skydive is closed'],
  collapsed: ['浮窗已折叠', 'Skydive is collapsed'],
  ready: ['可输入 · 麦克风已关闭', 'Ready · Microphone off'],
  listening: ['正在聆听', 'Listening'],
  running: ['正在执行', 'Running'],
  paused: [
    '额度提醒已暂停任务，继续将消耗额度',
    'Paused for usage. Continuing uses your allowance.'
  ],
  draft: ['电脑浮窗已有草稿，请先处理', 'Handle the existing desktop draft first'],
  unavailable: [
    '助手未连接，请在电脑启动 Orca 时允许专用助手',
    'Allow the helper when starting Orca on Windows'
  ],
  'check-draft': [
    '文字已填入，请在电脑确认，勿重复发送',
    'Check the desktop draft before retrying'
  ],
  'running-sent': ['已提交至 Skydive', 'Submitted to Skydive'],
  'unknown-mic': ['无法确认麦克风状态，请查看电脑', 'Check the microphone on your computer'],
  'no-mic': ['未找到麦克风状态，请查看电脑', 'Check the microphone on your computer'],
  focus: ['未能聚焦文字框，请在电脑展开浮窗', 'Expand the composer on your computer'],
  busy: ['操作进行中', 'An action is in progress'],
  unknown: ['结果不确定，请在电脑核对后再操作', 'Check Skydive before retrying'],
  disabled: ['本次 Orca 的助手已关闭', 'Helper disabled for this session'],
  stale: ['状态已变，请核对浮窗', 'Check the current Skydive state'],
  invalid: ['请检查输入内容', 'Check your input']
}
export function useSkydive(manage: Manage, uuid: () => string, zh: boolean) {
  const [text, setText] = useState('')
  const [state, setState] = useState('checking')
  const [notice, notify] = useState('')
  const [busy, setBusy] = useState(false)
  const api = useRef(manage)
  useEffect(() => {
    api.current = manage
  }, [manage])
  const version = useRef(0)
  const pending = useRef(false)
  useEffect(
    () =>
      observeHistory(2000, async (current) => {
        if (pending.current) {
          return
        }
        const old = version.current
        const r = await api
          .current({ kind: 'skydive', command: { op: 'status' } })
          .catch(() => null)
        if (current() && old === version.current && r?.status !== 'busy') {
          setState(r?.text ?? 'unavailable')
        }
      }),
    []
  )
  const label = (v: string) =>
    labels[v]?.[zh ? 0 : 1] ?? (zh ? '请检查电脑浮窗' : 'Check Skydive on your computer')
  async function run(op: Exclude<Command['op'], 'status'>) {
    if (pending.current) {
      return
    }
    const request = uuid()
    const command: Command = op === 'send' ? { op, request, text: text.trim() } : { op, request }
    pending.current = true
    version.current++
    setBusy(true)
    notify('')
    try {
      const r = await manage({ kind: 'skydive', command })
      const next = r.text ?? r.status
      if (op === 'send' && next === 'running-sent') {
        setText((old) => (old === text ? '' : old))
        notify(label(next))
        setState('running')
      } else {
        if (op === 'send' || !['ready', 'running', 'closed'].includes(next)) {
          notify(label(next))
        }
        setState(next)
      }
    } catch {
      notify(label('unknown'))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const action =
    state === 'paused'
      ? 'continue'
      : state === 'listening'
        ? 'mute'
        : state === 'closed' || state === 'collapsed'
          ? 'open'
          : 'send'
  const title = {
    continue: zh ? '继续（使用额度）' : 'Continue (uses quota)',
    mute: zh ? '停止聆听' : 'Mute',
    open: zh ? '打开浮窗并静音' : 'Open and mute',
    send: zh ? '发送到 Skydive' : 'Send to Skydive'
  }[action]
  const status = state === 'checking' ? (zh ? '正在连接…' : 'Connecting…') : label(state)
  return {
    text,
    setText,
    run,
    busy,
    status,
    notice: notice === status ? '' : notice,
    title,
    hint: zh
      ? '会共享屏幕并操作当前电脑。请留意执行过程。'
      : 'Shares the screen and controls this PC. Watch the task.',
    stop: zh ? '停止任务' : 'Stop task',
    disabled:
      busy ||
      (action === 'send' && (state !== 'ready' || !text.trim() || text.trim().length > 4000)),
    connected: !['unavailable', 'checking', 'disabled'].includes(state),
    submit: () => void run(action)
  }
}
