import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { refreshPairedMobileDevices, type PairedMobileDevice } from './paired-mobile-devices'

export function PhoneRoute({ device }: { device: PairedMobileDevice }): React.JSX.Element | null {
  const t = useTranslate()
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const route = device.connectionRoute
  if (!route) {
    return null
  }
  async function enable() {
    if (saving) {
      return
    }
    setSaving(true)
    try {
      if (!(await window.api.mobile.enablePhoneRelay(device.deviceId))) {
        throw new Error('unavailable')
      }
      await refreshPairedMobileDevices({ force: true })
    } catch {
      toast.error(
        t('mobileRouting.unavailable', 'Check your Orca sign-in and Relay status, then retry.')
      )
    } finally {
      setSaving(false)
      setConfirm(false)
    }
  }
  return (
    <div className="text-muted-foreground text-xs">
      {route === 'relay' ? (
        t('mobileRouting.auto', 'LAN preferred · Orca Relay enabled')
      ) : route === 'pending' ? (
        t(
          'mobileRouting.pending',
          'Waiting for Relay setup. Open Orca on this phone on the same LAN.'
        )
      ) : confirm ? (
        <>
          <p>
            {t(
              'mobileRouting.confirm',
              'Allow this phone to connect outside the LAN through Orca Relay?'
            )}
          </p>
          <Button size="sm" variant="outline" disabled={saving} onClick={() => void enable()}>
            {t('mobileRouting.allow', 'Allow')}
          </Button>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => setConfirm(false)}>
            {t('mobileRouting.cancel', 'Cancel')}
          </Button>
        </>
      ) : (
        <>
          {t('mobileRouting.lan', 'LAN only')} ·{' '}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setConfirm(true)}
          >
            {t('mobileRouting.enable', 'Enable Relay fallback')}
          </button>
        </>
      )}
    </div>
  )
}
