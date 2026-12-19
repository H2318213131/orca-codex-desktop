/** The rail never draws more ticks than this; a longer thread is sampled and listed. */
export const NATIVE_CHAT_RAIL_MAX_TICKS = 20

/** Each tick's hit height: 4.5px padding either side of a 2px mark. */
export const NATIVE_CHAT_RAIL_TICK_PITCH_PX = 11
const NATIVE_CHAT_RAIL_MIN_TICKS = 3
/** The rail is centered in the list, so this share leaves room above and below it before the composer. */
const NATIVE_CHAT_RAIL_MAX_HEIGHT_SHARE = 0.7

/** Ticks that fit within 70% of the list pane's height, capped at the long-thread maximum. */
export function nativeChatRailTickCapacity(
  listHeight: number,
  pitch = NATIVE_CHAT_RAIL_TICK_PITCH_PX
): number {
  const fit = Math.floor((listHeight * NATIVE_CHAT_RAIL_MAX_HEIGHT_SHARE) / pitch)
  return Math.min(NATIVE_CHAT_RAIL_MAX_TICKS, Math.max(NATIVE_CHAT_RAIL_MIN_TICKS, fit))
}

export type NativeChatRailItem = {
  id: string
  /** Virtualizer slot index, or null for unloaded outline-only history. */
  slotIndex: number | null
  /** Preview prose, whitespace collapsed. Empty when the message is images only. */
  text: string
  hasImages: boolean
  /** When it was sent; null for unloaded outline history or a transcript without times. */
  timestamp: number | null
  /** The host's preview of the agent's reply, on an outline item only. */
  reply?: string
  /** On an outline item that did not open its turn: the message that did. */
  turnKey?: string
}

/** A user message older than the loaded window, oldest first. */
export type NativeChatRailOutlineEntry = NativeChatRailItem & { slotIndex: null; timestamp: null }

/** Merge outline then loaded items, replacing outline copies with jump-capable slot identities. */
export function mergeNativeChatRailOutline(
  outline: readonly NativeChatRailOutlineEntry[] | null,
  loaded: readonly NativeChatRailItem[]
): readonly NativeChatRailItem[] {
  if (!outline || outline.length === 0) {
    return loaded
  }
  const loadedIds = new Set(loaded.map((item) => item.id))
  const unloaded = outline.filter((entry) => !loadedIds.has(entry.id))
  return unloaded.length === 0 ? loaded : [...unloaded, ...loaded]
}

/** Sample evenly while keeping both ends, the active tick and every focused/previewed tick. */
export function selectNativeChatRailTicks({
  items,
  keepIds = [],
  maxTicks = NATIVE_CHAT_RAIL_MAX_TICKS
}: {
  items: readonly NativeChatRailItem[]
  keepIds?: readonly (string | null)[]
  maxTicks?: number
}): readonly NativeChatRailItem[] {
  if (items.length <= maxTicks) {
    return items
  }

  const maxIndex = items.length - 1
  const sampled = new Set<number>()
  for (let slot = 0; slot < maxTicks; slot += 1) {
    sampled.add(Math.round((slot * maxIndex) / (maxTicks - 1)))
  }

  const kept = new Set<number>([0, maxIndex])
  for (const id of keepIds) {
    const index = id === null ? -1 : items.findIndex((item) => item.id === id)
    if (index >= 0) {
      kept.add(index)
    }
  }
  for (const keep of kept) {
    if (sampled.has(keep)) {
      continue
    }
    sampled.add(keep)
    // Evict only unkept interior neighbors so sampling cannot imply a false thread start/end.
    let evict: number | null = null
    let evictDistance = Number.POSITIVE_INFINITY
    for (const index of sampled) {
      const distance = Math.abs(index - keep)
      if (!kept.has(index) && distance < evictDistance) {
        evict = index
        evictDistance = distance
      }
    }
    if (evict !== null) {
      sampled.delete(evict)
    }
  }

  const ordered: NativeChatRailItem[] = []
  for (const index of Array.from(sampled).sort((left, right) => left - right)) {
    const item = items[index]
    if (item) {
      ordered.push(item)
    }
  }
  return ordered
}
