import { useContext, useId, useLayoutEffect, useRef, type ComponentProps } from 'react'
import { MessageBox } from '../../../../components/composer-input/MessageBox'
import {
  insertDictationText,
  readMobileDictationAnchor,
  type MobileDictationAnchor
} from '../../../../dictation/mobile-dictation-text-insertion'
import {
  blurMobileNativeChatTextDestination,
  registerMobileNativeChatTextDestination
} from '../../composer/drafts/mobile-native-chat-draft-inputs'
import {
  MobileNativeChatComposerMic,
  MobileQuestionMicContext
} from '../../composer/dictation/MobileNativeChatComposerMic'

export function MobileQuestionAnswerBox({
  value,
  onChangeText,
  ...props
}: ComponentProps<typeof MessageBox>) {
  const mic = useContext(MobileQuestionMicContext)
  const scope = useId()
  const selection = useRef<MobileDictationAnchor | null>(null)
  const latest = useRef({ value, onChangeText })
  useLayoutEffect(() => {
    latest.current = { value, onChangeText }
  }, [value, onChangeText])
  const enabled = !!mic?.onMicPress && props.editable !== false
  useLayoutEffect(() => {
    if (!enabled) {
      return
    }
    let open = true
    const unregister = registerMobileNativeChatTextDestination(scope, () => {
      const anchor = selection.current
      return {
        // A closed question has no persistent composer draft to receive late words.
        scope: null,
        anchor,
        insert: (text) => {
          if (!open) {
            return false
          }
          const next = insertDictationText(latest.current.value, text, anchor)
          latest.current.onChangeText(next.text)
          return true
        }
      }
    })
    return () => {
      open = false
      unregister()
      blurMobileNativeChatTextDestination(scope)
    }
  }, [enabled, scope])
  return (
    <MessageBox
      {...props}
      value={value}
      onChangeText={onChangeText}
      onSelectionChange={(event) => {
        selection.current = readMobileDictationAnchor(event, value)
      }}
      trailing={
        enabled && mic ? (
          <MobileNativeChatComposerMic {...mic} targetScope={scope} disabled={false} />
        ) : undefined
      }
    />
  )
}
