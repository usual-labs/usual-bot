/**
 * Placeholder for the port of UsualUI/Profile/ProfilePanel.swift (and ProfilePhone.swift): a Bot's
 * profile. The shell shows it in the side panel beside the chat on a wide page
 * (`/c/:contactId/profile`) and as a page over the chat on a phone, with the close or back button
 * already drawn. Its own pages (routines, skills, apps, vault, machine) are addresses under it:
 * read the page with `useShellRoute().profilePage`, go to one with `useShellNavigation().openProfile(page)`.
 */
import { ComingSoon } from '@/components/ComingSoon'

export function ProfilePanel(props: { gatewayId: string; contactId: string }) {
  return (
    <div data-gateway={props.gatewayId} data-contact={props.contactId} className="h-full">
      <ComingSoon title="The Bot’s profile shows here." />
    </div>
  )
}
