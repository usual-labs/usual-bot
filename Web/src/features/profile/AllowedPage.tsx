/**
 * Port of UsualUI/Profile/AllowedView.swift: what a Bot may do without asking. What you allowed in its
 * chat, and its Always-allow rules, which you can remove. The Mac's chat menu and the line above the
 * message box open it in a sheet; here they open this page of the Bot's profile.
 *
 * Registered as the profile's Allowed page, after Vault, as the Mac lists it.
 */
import { ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { registerProfilePage, type ProfilePageProps } from '@/features/profile/extensions'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'
import { type AllowRule, gatewayAllowLists, isGlob, ruleCovers } from '@/model/chat/alwaysAllowList'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'
import { isDesktop } from '@/lib/desktop'

export function AllowedPage({ gateway, contact }: ProfilePageProps) {
  const list = useModel(gatewayAllowLists(gateway).list(contact))
  const thread = useThread(contact.id)
  const online = gateway.linkState.kind === 'online' || gateway.isDemo
  const [removing, setRemoving] = useState<AllowRule | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const agentName = contact.name

  useEffect(() => {
    void list.refresh()
  }, [list, online])

  const remove = (rule: AllowRule) => {
    setRemoving(null)
    setIsRemoving(true)
    void list.remove(rule).finally(() => setIsRemoving(false))
  }

  return (
    <ProfileForm>
      {thread && (
        <ProfileSection
          title="In This Chat"
          footer="Hermes keeps these until the chat starts over or the gateway restarts, and can’t turn one off sooner. To take them back now, start a fresh chat: it begins with none."
        >
          {thread.allowedInChat.length === 0 && <ProfileNote>Nothing yet. Choosing Allow in this chat on a card adds the command here.</ProfileNote>}
          {thread.allowedInChat.map((command) => (
            <div key={command} className="flex flex-col gap-0.5 px-3.5 py-2.5">
              <span className="line-clamp-2 font-mono text-[13.5px] break-all text-ink">{command}</span>
              <span className="text-[12.5px] text-secondary-ink">And commands like it, until this chat starts over</span>
            </div>
          ))}
          {thread.allowedInChat.length > 0 && thread.hidesAllowedLine && (
            <ProfileRow>
              <button type="button" onClick={() => thread.showAllowedLine()} className="cursor-pointer text-[14px] text-ink outline-none hover:opacity-80 focus-visible:underline">
                Show Above the Message Box
              </button>
            </ProfileRow>
          )}
        </ProfileSection>
      )}
      <ProfileSection
        title="Always Allowed"
        footer={`${agentName} runs these without asking, in every chat, room and routine. Hermes saves one when you choose Always allow on a card. Removing one makes ${agentName} ask again; it never allows anything new.`}
      >
        {list.phase === 'loading' && <ProfileLoading label="Loading the rules" />}
        {list.phase === 'failed' && (
          <>
            <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />
            <ProfileNote>They’re in command_allowlist in {agentName}’s config.yaml on the gateway, where Hermes saves them.</ProfileNote>
          </>
        )}
        {list.phase === 'ready' && (
          <>
            {list.isOldFormat ? (
              <ProfileNote>
                {agentName} has rules saved in an older form {isDesktop ? 'Usual Bot' : 'this page'} can’t read. Hermes still uses them. See command_allowlist in {agentName}’s config.yaml on the gateway.
              </ProfileNote>
            ) : (
              list.rules.length === 0 && <ProfileNote>None. Choosing Always allow on a card adds a rule here.</ProfileNote>
            )}
            {list.rules.map((rule) => (
              <div key={rule} className="flex items-baseline gap-3 px-3.5 py-2.5">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="line-clamp-3 font-mono text-[13.5px] break-all text-ink">{rule}</span>
                  <span className="text-[12.5px] text-secondary-ink">{ruleCovers(rule)}</span>
                </span>
                <button
                  type="button"
                  disabled={!online || isRemoving}
                  onClick={() => setRemoving(rule)}
                  aria-label={`Remove “${rule}”`}
                  aria-description={`Asks first. ${agentName} will ask again before running it.`}
                  className="shrink-0 cursor-pointer rounded-md text-[13px] text-danger outline-none hover:opacity-80 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40"
                >
                  Remove
                </button>
              </div>
            ))}
            {!online && list.rules.length > 0 && <ProfileNote>Rules can be removed once the gateway is back.</ProfileNote>}
            {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
          </>
        )}
      </ProfileSection>
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent className="bg-floating shadow-float">
          {removing !== null && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove “{removing}”?</AlertDialogTitle>
                <AlertDialogDescription>
                  {agentName} will ask you again before it runs {isGlob(removing) ? `commands matching “${removing}”` : `“${removing}”`}. This changes {agentName}’s settings on the gateway, for every chat and routine.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-on-color hover:bg-destructive/90" onClick={() => remove(removing)}>
                  Remove Rule
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </ProfileForm>
  )
}

/** The Allowed row's count: nothing until the list has loaded, so a count is never a guess. */
function useAllowedCount({ gateway, contact }: ProfilePageProps): string | null {
  const list = useModel(gatewayAllowLists(gateway).list(contact))
  return list.phase === 'ready' ? list.rules.length.toLocaleString() : null
}

registerProfilePage({
  id: 'allowed',
  title: 'Allowed',
  icon: ShieldCheck,
  after: 'vault',
  useValue: useAllowedCount,
  load: ({ gateway, contact }) => void gatewayAllowLists(gateway).list(contact).refresh(),
  render: (props) => <AllowedPage {...props} />
})
