/**
 * A Bot's profile on the phone's layout, a page over the chat at `/c/:contactId/profile`. It draws Back itself,
 * since its own pages (routines, skills, apps, vault, machine, addresses under it) go back to the profile
 * first. A wide page has it as a tab (`TabContent`).
 */
import { BotProfile } from '@/features/profile/BotProfile'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'

export function ProfilePanel({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const route = useShellRoute()
  const navigation = useShellNavigation()
  return (
    <BotProfile
      gatewayId={gatewayId}
      contactId={contactId}
      layout="page"
      page={route.kind === 'chat' ? route.profilePage : ''}
      onPageChange={(page) => navigation.openProfile(page)}
      onRemoved={() => navigation.closeChat()}
      onClose={() => navigation.closeDetails()}
    />
  )
}
