/**
 * A Bot's profile where the shell shows it: the side panel beside the chat on a wide page
 * (`/c/:contactId/profile`), a page over the chat on a phone. The shell draws the panel's close
 * button; on a phone the profile draws Back itself, since its own pages (routines, skills, apps,
 * vault, machine, addresses under it) go back to the profile first.
 */
import { BotProfile } from '@/features/profile/BotProfile'
import { useShell } from '@/features/shell/ShellContext'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'

export function ProfilePanel(props: { gatewayId: string; contactId: string }) {
  const shell = useShell()
  const route = useShellRoute()
  const navigation = useShellNavigation()
  return (
    <BotProfile
      gatewayId={props.gatewayId}
      contactId={props.contactId}
      layout={shell.isPhone ? 'page' : 'panel'}
      page={route.kind === 'chat' ? route.profilePage : ''}
      onPageChange={(page) => navigation.openProfile(page)}
      onRemoved={() => navigation.closeChat()}
      // On a phone the profile draws the page's one Back; beside the chat the shell has the close button.
      onClose={shell.isPhone ? () => navigation.closeDetails() : undefined}
    />
  )
}
