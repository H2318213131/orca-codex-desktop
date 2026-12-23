import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Button } from '../../ui/button'
import { Textarea } from '../../ui/textarea'
import { directFallbackAddress } from '../../../../../shared/remote-runtime/pairing/mobile-direct-fallback'
import { MAX_MOBILE_PAIRING_CUSTOM_ADDRESSES } from '../../../../../shared/remote-runtime/pairing/mobile-pairing-custom-address'

export function MobileDirectAddresses(): React.JSX.Element {
  const t = useTranslate()
  const saved = useAppStore((s) => s.settings?.mobileDirectFallbackAddresses)
  const update = useAppStore((s) => s.updateSettings)
  const [edit, setEdit] = useState<string>()
  const [saving, setSaving] = useState(false)
  const original = Array.isArray(saved) ? saved.join('\n') : ''
  const text = edit ?? original
  const lines = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const parsed = lines.map(directFallbackAddress)
  const invalid = parsed.includes(null) || parsed.length > MAX_MOBILE_PAIRING_CUSTOM_ADDRESSES
  const save = async () => {
    if (invalid || saving) {
      return
    }
    setSaving(true)
    try {
      await update({
        mobileDirectFallbackAddresses: [...new Set(parsed.filter((v) => v !== null))]
      })
      setEdit(undefined)
      toast.success(t('mobileRouting.saved', 'Backup addresses saved'))
    } catch {
      toast.error(t('mobileRouting.failed', 'Could not save backup addresses'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="space-y-2">
      <label htmlFor="mobile-backup-addresses" className="text-sm font-medium">
        {t('mobileRouting.title', 'Backup direct addresses')}
      </label>
      <p className="text-xs text-muted-foreground">
        {t(
          'mobileRouting.detail',
          'Orca checks this computer’s network addresses automatically. Add trusted IP addresses or hostnames for paired phones to try when the address changes. Use one per line, with an optional port.'
        )}
      </p>
      <Textarea
        id="mobile-backup-addresses"
        value={text}
        rows={3}
        placeholder={'192.168.1.20\nlaptop.local'}
        spellCheck={false}
        disabled={saving}
        aria-invalid={invalid}
        onChange={(event) => setEdit(event.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {invalid
            ? t(
                'mobileRouting.invalid',
                'Enter up to 50 IP addresses or hostnames without paths, credentials or URLs.'
              )
            : t(
                'mobileRouting.port',
                'Without a port, Orca uses the current desktop port. Clear and save to remove all backups.'
              )}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={invalid || saving || text === original}
          onClick={() => void save()}
        >
          {t('mobileRouting.save', 'Save')}
        </Button>
      </div>
    </div>
  )
}
