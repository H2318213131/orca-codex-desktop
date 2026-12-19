import { SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import {
  defaultRecentRange,
  recentRangeLabel,
  recentRanges,
  type RecentRange
} from '../../../../../../shared/ai-vault/local-codex-recent'
import { Fragment } from 'react'

export function CodexRecentMenu({
  range = defaultRecentRange,
  zh,
  choose
}: {
  range?: RecentRange
  zh: boolean
  choose: (value: RecentRange) => void
}) {
  const label = recentRangeLabel(range, zh)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          title={label}
          aria-label={label}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <span className="text-xs text-muted-foreground">{label}</span>
          <SlidersHorizontal size={13} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuRadioGroup value={range}>
          {recentRanges.map((value) => (
            <Fragment key={value}>
              {value === '24h' && <DropdownMenuSeparator />}
              <DropdownMenuRadioItem indicator="check" value={value} onSelect={() => choose(value)}>
                {recentRangeLabel(value, zh)}
              </DropdownMenuRadioItem>
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
