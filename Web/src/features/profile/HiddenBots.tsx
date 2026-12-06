/**
 * Port of UsualUI/Settings/HiddenBotsSection.swift: Bots hidden from the sidebar, here or in the
 * official app, each with a way back. Shown even with none, so you can find where they go. For
 * Settings › General.
 */
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { Button } from '@/components/ui/button'
import { describeError } from '@/gateway/errors'
import { showBot } from '@/model/bots/editing'
import { type Contact, rosterOrder } from '@/model/contact'
import { useActiveGateway } from '@/model/react'
import { ProfileNote, ProfileRow, ProfileSection } from '@/features/profile/ProfileParts'

export function HiddenBotsSettings() {
  const gateway = useActiveGateway()
  const [showing, setShowing] = useState<Set<string>>(new Set())
  const [problem, setProblem] = useState<string | null>(null)
  if (!gateway) return null
  const bots = [...gateway.hiddenBots].sort(rosterOrder)
  const unavailable = gateway.botEditingUnavailable
  const show = async (bot: Contact) => {
    setShowing((current) => new Set(current).add(bot.id))
    setProblem(null)
    try {
      await showBot(gateway, bot)
    } catch (error) {
      setProblem(`${bot.name} is still hidden. ${describeError(error)}`)
    } finally {
      setShowing((current) => {
        const next = new Set(current)
        next.delete(bot.id)
        return next
      })
    }
  }
  return (
    <ProfileSection
      title="Hidden Bots"
      footer={
        <div className="flex flex-col gap-1.5">
          {problem && (
            <p className="text-danger" role="alert">
              {problem}
            </p>
          )}
          {bots.length > 0 && unavailable && <p>{unavailable}</p>}
          <p>Hidden Bots keep working: their routines run and they reply in rooms, but they don’t notify you. To hide one, use its menu in the sidebar.</p>
        </div>
      }
    >
      {bots.length === 0 && <ProfileNote>No hidden Bots.</ProfileNote>}
      {bots.map((bot) => (
        <ProfileRow key={bot.id} className="gap-2.5">
          <AgentAvatar contact={{ ...bot, activity: 'idle' }} size={26} />
          <span className="min-w-0 flex-1 truncate">{bot.name}</span>
          {showing.has(bot.id) ? (
            <LoaderCircle className="size-4 animate-spin text-secondary-ink" role="status" aria-label={`Showing ${bot.name}`} />
          ) : (
            <Button type="button" variant="outline" size="xs" disabled={unavailable !== null} aria-label={`Show ${bot.name}`} onClick={() => void show(bot)}>
              Show
            </Button>
          )}
        </ProfileRow>
      ))}
    </ProfileSection>
  )
}
