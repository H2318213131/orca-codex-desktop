import { useState } from 'react'
import { useAppStore } from '@/store/index'
import type { ComposerCardProps } from '@/hooks/useComposerState'
import type { ComposerModalData } from './composer-modal-data'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { agentChoicePending } from '@/lib/agent-session/launch/inventory/host-chat-program'
import type { AgentLaunchSurface } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { composerLaunchWorkspace } from '@/lib/workspace/creation/quick-workspace-agent-selection'
import {
  pickQuickWorkspaceAgent,
  resolveQuickWorkspaceAgentSelection
} from '../../../../../shared/agent-launch/catalog/quick-workspace-agent-selection'
import { useAgentsOfferedForLaunch } from '@/lib/agent-session/launch/inventory/host-chat-program-acquisition'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'

export function useComposerAgentChoice(
  cardProps: ComposerCardProps,
  modalData: ComposerModalData,
  active: boolean
) {
  const settings = useAppStore((s) => s.settings)
  // User picks outrank newly detected preferences. Derive from an override so detection stays current without an effect-driven extra commit.
  const [quickAgentOverride, setQuickAgentOverride] = useState<TuiAgent | null | undefined>(
    modalData.recovery?.agent
  )
  // The picker rows' workspace when known, so the offered list and the rows read one host.
  const launchWorkspace =
    cardProps.agentRows?.target.workspace ?? composerLaunchWorkspace(cardProps)
  const offeredAgentIds = useAgentsOfferedForLaunch(launchWorkspace, cardProps.detectedAgentIds)
  const detected = cardProps.detectedAgentIds ? [...cardProps.detectedAgentIds] : null
  const choicePending = (agent: TuiAgent): boolean =>
    agentChoicePending(useAppStore.getState(), agent, launchWorkspace, detected)
  const observation = useAgentMenuObservation(
    cardProps.agentRows?.target ?? null,
    active && Boolean(cardProps.agentRows),
    cardProps.agentRows?.detectionTarget,
    { wakeOnOpen: true }
  )
  // The rows' host list governs picks; until a paired server states it, preselect by this client's list.
  const disabledTuiAgents = observation.preferences.disabledTuiAgents
  // Pending discovery preserves the existing catalog fallback; current facts settle the default.
  const [desktopTarget, pickDesktop] = useState<string>()
  const allowDesktop =
    !!window.api?.aiVault?.localCodex?.manage &&
    !!window.api.aiVault.localCodex.send &&
    cardProps.agentRows?.detectionTarget?.kind === 'local' &&
    (launchWorkspace.executionHostId ?? 'local') === 'local' &&
    !cardProps.selectedEphemeralVmRecipeId
  const desktopKey = allowDesktop
    ? JSON.stringify([
        cardProps.selectedProjectId,
        cardProps.repoId,
        cardProps.agentRows?.target.workspace.kind
      ])
    : undefined
  if (desktopTarget && desktopTarget !== desktopKey) {
    pickDesktop(undefined)
  }
  const desktopSelected = !!desktopTarget && desktopTarget === desktopKey
  const preferredQuickAgent = pickQuickWorkspaceAgent(
    settings?.defaultTuiAgent,
    cardProps.detectedAgentIds,
    observation.preferencesInherited ? settings?.disabledTuiAgents : disabledTuiAgents,
    offeredAgentIds,
    choicePending
  )
  // An explicit pick stays valid where it opens as a chat without its CLI.
  const resolvedQuickAgentSelection = resolveQuickWorkspaceAgentSelection({
    quickAgentOverride,
    preferredQuickAgent,
    detectedAgentIds: cardProps.detectedAgentIds,
    offeredAgentIds,
    selectedChoiceUnresolved: Boolean(quickAgentOverride && choicePending(quickAgentOverride)),
    disabledTuiAgents
  })
  if (resolvedQuickAgentSelection.quickAgentOverride !== quickAgentOverride) {
    // Repair invalid picks before children render an unavailable option.
    setQuickAgentOverride(resolvedQuickAgentSelection.quickAgentOverride)
  }
  const quickAgent = resolvedQuickAgentSelection.quickAgent
  const chipAgentIds =
    offeredAgentIds &&
    new Set([...offeredAgentIds, ...(quickAgent && choicePending(quickAgent) ? [quickAgent] : [])])
  // Why keyed by agent: a pick repaired to another agent must not carry the old one's surface.
  const [quickAgentPick, setQuickAgentPick] = useState<
    Omit<NonNullable<ComposerModalData['recovery']>, 'note'>
  >(modalData.recovery ?? { agent: null })
  const pickerDraft =
    quickAgentPick.agent === quickAgent && quickAgentPick.contextKey === observation.contextKey
      ? quickAgentPick.draft
      : undefined
  const quickAgentSurface = quickAgentPick.agent === quickAgent ? quickAgentPick.surface : undefined
  const launchSelection = observation.selectionFor(quickAgent, quickAgentSurface)

  const handleQuickAgentChange = (
    agent: TuiAgent | null,
    surface?: AgentLaunchSurface,
    draft?: AgentPickerDraft,
    entry?: AgentPickerEntry
  ) => {
    pickDesktop(undefined)
    setQuickAgentOverride(agent)
    setQuickAgentPick({ agent, surface, draft, entry, contextKey: observation.contextKey })
  }

  const desktopCodex = desktopKey
    ? {
        selected: desktopSelected,
        choose: () => {
          handleQuickAgentChange(null)
          pickDesktop(desktopKey)
        }
      }
    : undefined
  return {
    desktopCodex,
    desktopSelected,
    quickAgent,
    launchSelection,
    quickAgentPick,
    pickerDraft,
    quickAgentSurface,
    observation,
    chipAgentIds,
    handleQuickAgentChange
  }
}
