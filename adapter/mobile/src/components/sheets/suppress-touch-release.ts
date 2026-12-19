import { Platform } from 'react-native'

// WebView can retarget the release click to the backdrop of a just-opened drawer.
export function suppressTouchRelease() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return
  }
  const controller = new AbortController()
  const options = { capture: true, once: true, signal: controller.signal }
  const clear = () => controller.abort()
  document.addEventListener(
    'touchend',
    (event) => {
      if (event.cancelable) {
        event.preventDefault()
      }
      clear()
    },
    { ...options, passive: false }
  )
  document.addEventListener('touchcancel', clear, options)
  document.addEventListener('touchstart', clear, options)
}
