import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', async () => {
  const { createInMemoryAsyncStorage } = await import('../test-support/in-memory-async-storage')
  return { default: createInMemoryAsyncStorage() }
})

it.each(['device', 'legacy'])(
  'restores only unsent Codex text after a fresh page (%s)',
  async (backend) => {
    const rows = new Map<string, string | null>()
    async function open(host: string, thread: string, reload = true) {
      if (reload) {
        vi.resetModules()
      }
      if (backend === 'device') {
        const { publishPageDeviceStore } =
          await import('../mobile-web-shell/bridge/page-storage/page-device-store')
        publishPageDeviceStore({
          available: () => true,
          read: async (_, keys) => ({
            status: 'ok',
            values: keys.map((key) => rows.get(key) ?? null)
          }),
          write: async (_, ops) => {
            for (const { key, value } of ops) {
              rows.set(key, value)
            }
            return { written: true }
          }
        })
      }
      const store =
        await import('../session/native-chat/composer/drafts/mobile-native-chat-draft-store')
      const { useMobileCodexDraftScope } = await import('./use-mobile-codex-draft-scope')
      let scope = ''
      let text = ''
      function Draft() {
        scope = useMobileCodexDraftScope(host, thread)
        text = store.useMobileNativeChatDraft(scope)
        return null
      }
      let page: ReactTestRenderer
      await act(async () => {
        page = create(createElement(Draft))
      })
      return {
        text,
        edit: (value: string) => act(() => store.editMobileNativeChatDraft(scope, value)),
        close: async () => {
          await act(async () => page.unmount())
        }
      }
    }
    const first = await open('host-a', 'thread')
    await first.edit('离线草稿\n未发送')
    await first.close()
    for (const [host, id] of [
      ['host-b', 'thread'],
      ['host-a', 'side'],
      ['host-a', 'draft:chats']
    ]) {
      const other = await open(host, id, false)
      expect(other.text).toBe('')
      await other.close()
    }
    const restored = await open('host-a', 'thread')
    expect(restored.text).toBe('离线草稿\n未发送')
    await restored.edit('')
    await restored.close()
    const cleared = await open('host-a', 'thread')
    expect(cleared.text).toBe('')
    await cleared.close()
  },
  30_000
)
