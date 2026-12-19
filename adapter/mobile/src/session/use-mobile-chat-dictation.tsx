import type { MobileDictationScreenRoute } from './mobile-screen-dictation-scope'
import { useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useRouteHandoff } from '../navigation/route-handoff'
import { useMobileScreenDictation } from './use-mobile-screen-dictation'
import { useMobileDictationLive } from '../dictation/use-mobile-dictation-live'
import {
  MobileQuestionMicContext,
  type MobileNativeChatMicProps
} from './native-chat/composer/dictation/MobileNativeChatComposerMic'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { useBackClaim } from '../navigation/use-back-claim'
import { MobileDictationLiveContext } from '../dictation/mobile-dictation-live-context'
import { MobileNativeChatDictationPreviewContext } from './native-chat/composer/dictation/mobile-native-chat-dictation-preview-context'
import { MobileDictationSetupSheet } from '../dictation/setup/MobileDictationSetupSheet'
import { focusMobileNativeChatTextDestination } from './native-chat/composer/drafts/mobile-native-chat-draft-inputs'
import { TransientToast, useTransientToast } from '../components/feedback/TransientToast'
import { View } from 'react-native'

const noTerminal = () => Promise.resolve(false)

export function useMobileChatDictation({
  client,
  connected,
  hostId,
  route,
  draft,
  onBack
}: {
  client: RpcClient
  connected: boolean
  hostId: string
  route: MobileDictationScreenRoute
  draft: { key: string; edit: Dispatch<SetStateAction<string>> }
  onBack?: () => void
}) {
  const router = useRouteHandoff()
  // The chat's passing toast, not the chat's send-error banner; the dictation host speaks it.
  const toast = useTransientToast()
  const [showDictationSetup, setShowDictationSetup] = useState(false)
  const [dictationMode, setDictationMode] = useState<string | undefined>('toggle')
  const [dictationEnabled, setDictationEnabled] = useState(true)
  // A chat has no terminal: its composer is always shown and takes the words.
  const activeHandleRef = useRef<string | null>(null)
  const dictationRouteContextRef = useRef<{ readonly handle: string } | null>(null)
  const showNativeChatRef = useRef(true)
  const screen = useMobileScreenDictation(
    {
      hostId,
      worktreeId: '',
      client,
      connState: connected ? 'connected' : 'disconnected',
      activeHandle: null,
      activeHandleRef,
      setShowDictationSetup,
      dictationRouteContextRef,
      flushPendingLiveInputBeforeExternalSend: noTerminal,
      canSend: false,
      showToast: toast.showToast,
      router,
      dictationMode,
      setDictationMode,
      setDictationEnabled
    },
    {
      showNativeChat: true,
      showNativeChatRef,
      chatComposerScopeKey: draft.key,
      setChatComposerText: draft.edit
    },
    noTerminal,
    route
  )
  const { dictation, dictationLeaveHold: leaveHold } = screen
  // Leaving the chat's page ends its dictation, so the first Back stops it and inserts what was said.
  useBackClaim(leaveHold.holdsLeave ? leaveHold.hold : null)
  const live = useMobileDictationLive(dictation, screen.cancelDictation, hostId)
  // The mic makes this chat's draft the target before it starts, as focusing its field does; another
  // chat's field may still hold the page's focus.
  const here = (start: () => void) => () => {
    focusMobileNativeChatTextDestination(draft.key)
    start()
  }
  const mic: MobileNativeChatMicProps = {
    onMicPress: dictationEnabled ? here(screen.handleDictationToggle) : undefined,
    micActive: dictation.isStarting || dictation.isRecording,
    micStarting: dictation.isStarting,
    micProcessing: dictation.isProcessing,
    dictationMode,
    onMicPressIn: here(screen.handleDictationPressIn),
    onMicPressOut: screen.handleDictationPressOut
  }
  return {
    mic,
    questionMic: {
      ...mic,
      onMicPress: dictationEnabled ? screen.handleDictationToggle : undefined,
      onMicPressIn: screen.handleDictationPressIn
    },
    live,
    preview: screen.chatDictationPreview,
    back: () => {
      if (!leaveHold.hold()) {
        if (onBack) {
          onBack()
        } else {
          router.back()
        }
      }
    },
    setup: { visible: showDictationSetup, close: screen.closeDictationSetup },
    toast: toast.message
  }
}

/** The chat composer's dictation controls and words heard so far, its toast just above the composer,
 *  and the setup sheet its mic opens. */
export function MobileChatDictationScope({
  dictation,
  client,
  children
}: {
  dictation: ReturnType<typeof useMobileChatDictation>
  client: RpcClient
  children: ReactNode
}) {
  return (
    <MobileDictationLiveContext.Provider value={dictation.live}>
      <MobileNativeChatDictationPreviewContext.Provider value={dictation.preview}>
        <View>
          <TransientToast message={dictation.toast} bottomInset={0} />
        </View>
        <MobileQuestionMicContext.Provider value={dictation.questionMic}>
          {children}
        </MobileQuestionMicContext.Provider>
      </MobileNativeChatDictationPreviewContext.Provider>
      <MobileDictationSetupSheet
        visible={dictation.setup.visible}
        client={client}
        onClose={dictation.setup.close}
        onReady={dictation.setup.close}
      />
    </MobileDictationLiveContext.Provider>
  )
}
