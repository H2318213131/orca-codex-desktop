import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import type { LocalCodexChange } from '../../../../../../shared/ai-vault/contracts/local-codex-history'
export function useCodexGroupOrder(grouped: boolean, change?: (change: LocalCodexChange) => void) {
  const drag = useRef<{ kind: 'thread' | 'project'; id: string; group: string } | null>(null)

  const [marker, setMarker] = useState('')
  function sortable(kind: 'thread' | 'project', id: string, group: string, ids: string[]) {
    if (!change || !grouped || !ids.includes(id) || ids.length < 2) {
      return {}
    }
    const index = ids.indexOf(id)
    function destination() {
      const from = drag.current
      if (
        !from ||
        from.group !== group ||
        from.kind !== kind ||
        !ids.includes(from.id) ||
        from.id === id
      ) {
        return null
      }
      return { kind, id: from.id, target: id, after: index > ids.indexOf(from.id) }
    }
    function end() {
      drag.current = null
      setMarker('')
    }
    return {
      draggable: true,
      style:
        marker === id
          ? {
              boxShadow: destination()?.after
                ? 'inset 0 -2px currentColor'
                : 'inset 0 2px currentColor'
            }
          : undefined,
      onDragStart: (event: DragEvent) => {
        drag.current = { kind, id, group }
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-orca-codex', kind)
      },
      onDragOver: (event: DragEvent) => {
        if (destination()) {
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          setMarker(id)
        }
      },
      onDrop: (event: DragEvent) => {
        const move = destination()
        end()
        if (move) {
          event.preventDefault()
          event.stopPropagation()
          change?.(move)
        }
      },
      onDragEnd: end,
      onKeyDown: (event: KeyboardEvent) => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) {
          return
        }
        event.preventDefault()
        const after = event.key === 'ArrowDown'
        const target = ids[index + (after ? 1 : -1)]
        if (target) {
          change?.({ kind, id, target, after })
        }
      }
    }
  }

  return sortable
}
