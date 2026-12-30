import { useArtifactsOf } from '@/features/artifacts/useArtifactsOf'
import type { TabNames } from '@/features/pane/tabWords'
import type { Artifact } from '@/model/artifacts/artifact'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import type { ArtifactTab, PaneTab } from '@/model/pane/tabs'

/** What side chats and artifacts are called now, for the tabs that show them. */
export function useTabNames(gateway: GatewayModel, contact: Contact, tabs: readonly PaneTab[]): Required<TabNames> {
  const sideChats = useModel(gateway.sideChats)
  const whose = (tab: ArtifactTab) => tab.profile ?? profileOf(contact)
  const artifact = (tab: ArtifactTab): Artifact | null => artifactsOf(gateway).of(whose(tab)).get(tab.id)
  const shown = tabs.filter((tab): tab is ArtifactTab => tab.kind === 'artifact')
  useArtifactsOf(gateway, shown.map(whose), () => JSON.stringify(shown.map(artifact).map((found) => found && [found.name, found.icon, found.isPinned])))
  return { sideChats, artifact }
}
