/**
 * Port of UsualUI/Settings/UsageSettings.swift: Settings › Usage, where tokens went across Bots,
 * over time and by Bot, as Hermes reports it, under each subscription's limits. A Bot opens its
 * own numbers in place, with a way back to all of them.
 */
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { agentTint } from '@/components/avatar/avatarStyle'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { type BotUsage, type UsageOverview, type UsagePeriod, usagePeriods } from '@/model/usage/UsageOverview'
import { reportTotal, type UsageReport } from '@/model/usage/usageReport'
import { ProfileForm, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { PlanLimitSections } from '@/features/usage/PlanLimits'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { percent, periodTitle, share, ShareBar, usageAmount, UsageBreakdown, UsageChart, UsageTotals } from '@/features/usage/UsageParts'

export function UsageSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <ProfileForm>
        <ProfileSection>
          <ProfileNote>You’re not connected to a gateway. Sign in from the main window.</ProfileNote>
        </ProfileSection>
      </ProfileForm>
    )
  }
  return <GatewayUsage key={gateway.id} gateway={gateway} />
}

function GatewayUsage({ gateway }: { gateway: GatewayModel }) {
  const features = profileFeatures(gateway)
  const usage = useModel(features.usage)
  const [openBotId, setOpenBotId] = useState<string | null>(null)
  const online = gateway.linkState.kind === 'online'
  // Loads the period on screen when it changes or the gateway comes back, unless its numbers are fresh.
  useEffect(() => {
    if (online && usage.isStale) void usage.refresh()
  }, [usage, usage.period, online])
  useEffect(() => {
    if (online) void features.planLimits.refresh()
  }, [features, online])

  if (openBotId) {
    const contact = gateway.contacts.find((item) => item.id === openBotId)
    const bot = usage.bots.find((item) => item.contact.id === openBotId)
    return (
      <ProfileForm>
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setOpenBotId(null)}>
          <ChevronLeft aria-hidden="true" />
          All Bots
        </Button>
        {contact && (
          <div className="flex items-center gap-2.5 px-1">
            <AgentAvatar contact={{ ...contact, activity: 'idle' }} size={32} />
            <h2 className="text-[18px] font-semibold text-ink">{contact.name}</h2>
          </div>
        )}
        <PeriodPicker usage={usage} />
        {bot ? (
          <ReportSections report={bot.report} usage={usage} />
        ) : usage.phase === 'ready' ? (
          <ProfileSection>
            <ProfileNote>No usage in the last {usage.period} days.</ProfileNote>
          </ProfileSection>
        ) : (
          <Waiting text="Loading usage…" />
        )}
      </ProfileForm>
    )
  }

  let body: ReactNode
  if (usage.phase === 'loading') {
    body =
      gateway.linkState.kind === 'online' ? (
        <Waiting text="Loading usage…" />
      ) : gateway.linkState.kind === 'connecting' ? (
        <Waiting text="Connecting…" />
      ) : (
        <ProfileSection>
          <ProfileNote>You’re offline. Usage loads when the gateway is back.</ProfileNote>
        </ProfileSection>
      )
  } else if (usage.phase === 'unsupported') {
    body = (
      <ProfileSection>
        <ProfileNote>This gateway’s Hermes doesn’t report usage. Updating Hermes on the gateway adds it.</ProfileNote>
      </ProfileSection>
    )
  } else if (usage.phase === 'failed') {
    body = (
      <ProfileSection>
        <div className="flex flex-col items-start gap-2 px-3.5 py-3">
          <p className="text-[13.5px] text-secondary-ink">Couldn’t load usage: {usage.failure}</p>
          <Button type="button" variant="outline" size="sm" disabled={!online} onClick={() => void usage.refresh()}>
            Try Again
          </Button>
        </div>
      </ProfileSection>
    )
  } else if (usage.bots.length === 0) {
    body = (
      <ProfileSection footer={<Notes usage={usage} gateway={gateway} />}>
        <div className="relative flex flex-col gap-1 px-3.5 py-3 pr-10">
          <p className="text-[15px] font-semibold text-ink">No usage yet</p>
          <p className="text-[13.5px] text-secondary-ink">No Bot used any tokens in the last {usage.period} days.</p>
          <RefreshMark shown={usage.isRefreshing} />
        </div>
      </ProfileSection>
    )
  } else {
    body = (
      <>
        <ReportSections report={usage.combined} usage={usage} />
        <ByBot usage={usage} gateway={gateway} open={setOpenBotId} />
      </>
    )
  }
  return (
    <ProfileForm>
      <PlanLimitSections limits={features.planLimits} />
      <PeriodPicker usage={usage} />
      {body}
    </ProfileForm>
  )
}

function PeriodPicker({ usage }: { usage: UsageOverview }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label="Period"
      value={String(usage.period)}
      onValueChange={(value) => value && usage.setPeriod(Number(value) as UsagePeriod)}
      className="w-full"
    >
      {usagePeriods.map((period) => (
        <ToggleGroupItem key={period} value={String(period)} className="flex-1">
          {periodTitle(period)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function Waiting({ text }: { text: string }) {
  return (
    <ProfileSection>
      <p className="flex items-center gap-2 px-3.5 py-3 text-[13.5px] text-secondary-ink" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        {text}
      </p>
    </ProfileSection>
  )
}

/** A spinner in the card's top corner while a refresh runs over numbers already shown. Its room is always kept, so nothing moves as it comes and goes. */
function RefreshMark({ shown }: { shown: boolean }) {
  if (!shown) return null
  return <LoaderCircle className="absolute top-3 right-3 size-4 animate-spin text-secondary-ink" role="status" aria-label="Refreshing" />
}

/** Totals, the chart and where the tokens went, for every Bot or one. Where the tokens went is the Advanced view's. */
function ReportSections({ report, usage }: { report: UsageReport; usage: UsageOverview }) {
  const advanced = useChatPreferences().advancedView
  return (
    <>
      <ProfileSection footer={advanced && 'Hermes files a conversation’s tokens under the day it began, and leaves out one that began before this period.'}>
        <div className="relative px-3.5 py-2.5 pr-10">
          <UsageTotals report={report} />
          <RefreshMark shown={usage.isRefreshing} />
        </div>
        <div className="px-3.5 py-2">
          <UsageChart report={report} period={usage.period} today={usage.today} />
        </div>
      </ProfileSection>
      {advanced && (
        <ProfileSection
          title="Where the tokens went"
          footer={
            report.jobs.length > 0 &&
            'The rest is background work Hermes does beside your chats with a side model. It isn’t split by day, so the chart leaves it out.'
          }
        >
          <UsageBreakdown report={report} />
        </ProfileSection>
      )}
    </>
  )
}

function ByBot({ usage, gateway, open }: { usage: UsageOverview; gateway: GatewayModel; open: (id: string) => void }) {
  const total = reportTotal(usage.combined)
  return (
    <ProfileSection
      title="By Bot"
      footer={
        <div className="flex flex-col gap-1.5">
          <p>A Bot’s usage covers its chats, routines, helpers and any other apps it talks in. Room replies count toward the Bot that wrote them.</p>
          <Notes usage={usage} gateway={gateway} />
        </div>
      }
    >
      {usage.bots.map((bot) => (
        <BotRow key={bot.contact.id} bot={bot} total={total} open={() => open(bot.contact.id)} />
      ))}
    </ProfileSection>
  )
}

function BotRow({ bot, total, open }: { bot: BotUsage; total: number; open: () => void }) {
  const advanced = useChatPreferences().advancedView
  const tokens = reportTotal(bot.report)
  const fraction = share(tokens, total)
  return (
    <button
      type="button"
      onClick={open}
      aria-description={`${percent(fraction)} of all tokens. Shows this Bot’s usage.`}
      className="flex w-full cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left outline-none hover:bg-selection focus-visible:bg-selection"
    >
      <AgentAvatar contact={{ ...bot.contact, activity: 'idle' }} size={30} />
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{bot.contact.name}</span>
          <span className="text-[13px] text-secondary-ink tabular-nums">{usageAmount(bot.report, advanced)}</span>
        </span>
        <ShareBar fraction={fraction} color={agentTint(bot.contact.id, bot.contact.tint)} />
      </span>
      <ChevronRight className="size-3.5 text-secondary-ink" aria-hidden="true" />
    </button>
  )
}

/** What didn't load, and how fresh the numbers are when the gateway is away. */
function Notes({ usage, gateway }: { usage: UsageOverview; gateway: GatewayModel }) {
  return (
    <>
      {usage.problems.map((problem) => (
        <p key={problem}>{problem}</p>
      ))}
      {gateway.linkState.kind === 'offline' && usage.loadedAt !== null && (
        <p>You’re offline. These numbers are from {new Date(usage.loadedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.</p>
      )}
    </>
  )
}
