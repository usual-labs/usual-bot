/** Settings › Usage: each subscription's limits, then where tokens went over time and by Bot, as Hermes reports it. */
import { type ReactNode, useEffect } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { agentTint } from '@/components/avatar/avatarStyle'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { formatCost, formatTokens, jobTitle, percent, periodTitle, share, usageAmount, usageKinds } from '@/features/usage/UsageParts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { isUsedUp, type PlanLimit } from '@/model/usage/planLimit'
import { type UsageOverview, usagePeriods } from '@/model/usage/UsageOverview'
import { reportTotal, type UsageReport } from '@/model/usage/usageReport'
import { BotAvatar } from '../kit/Avatar'
import { Bar, Segments, TryAgain } from '../kit/more'
import { usePages } from '../kit/pages'
import { Busy, Foot, Group, Note, PageScroll, Row } from '../kit/rows'
import { conjunction } from '../kit/words'
import { useTheme } from '../theme'
import { UsageChart, useKindColors } from './UsageChart'

export function UsagePage() {
  const gateway = useActiveGateway()
  return gateway ? <GatewayUsage key={gateway.id} gateway={gateway} /> : <PageScroll />
}

/** Loads the period on screen when it changes or the gateway comes back, unless its numbers are fresh. */
function useUsage(gateway: GatewayModel): UsageOverview {
  const usage = useModel(profileFeatures(gateway).usage)
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online && usage.isStale) void usage.refresh()
  }, [usage, usage.period, online])
  return usage
}

function GatewayUsage({ gateway }: { gateway: GatewayModel }) {
  const usage = useUsage(gateway)
  const online = gateway.linkState.kind === 'online'
  let body: ReactNode
  if (usage.phase === 'loading') body = <Group>{online ? <Busy label="Loading usage…" /> : gateway.linkState.kind === 'connecting' ? <Busy label="Connecting…" /> : <Note>You’re offline. Usage loads when the gateway is back.</Note>}</Group>
  else if (usage.phase === 'unsupported') {
    body = (
      <Group>
        <Note>This gateway’s Hermes doesn’t report usage. Updating Hermes on the gateway adds it.</Note>
      </Group>
    )
  } else if (usage.phase === 'failed') {
    body = (
      <Group>
        <Note tone="danger">Couldn’t load usage: {usage.failure}</Note>
        {online && <TryAgain run={() => usage.refresh()} />}
      </Group>
    )
  } else if (usage.bots.length === 0) {
    body = (
      <Group footer={<Notes usage={usage} gateway={gateway} />}>
        <Row label="No usage yet" detail={`No Bot used any tokens in the last ${usage.period} days.`} isBusy={usage.isRefreshing} />
      </Group>
    )
  } else {
    body = (
      <>
        <Report report={usage.combined} usage={usage} />
        <ByBot usage={usage} gateway={gateway} />
      </>
    )
  }
  return (
    <PageScroll>
      <PlanLimits gateway={gateway} />
      <Period usage={usage} />
      {body}
    </PageScroll>
  )
}

const Period = ({ usage }: { usage: UsageOverview }) => <Segments label="Period" value={String(usage.period)} options={usagePeriods.map((period) => ({ value: String(period), label: periodTitle(period) }))} onChange={(period) => usage.setPeriod(usagePeriods.find((other) => String(other) === period)!)} />

/** Totals, the chart and, in the Advanced view, where the tokens went: for every Bot or one. */
function Report({ report, usage }: { report: UsageReport; usage: UsageOverview }) {
  const { advancedView } = useChatPreferences()
  return (
    <>
      <Group footer={advancedView ? 'Hermes files a conversation’s tokens under the day it began, and leaves out one that began before this period.' : undefined}>
        <View style={styles.totals}>
          {(advancedView || !report.cost) && <Stat label="Tokens" value={formatTokens(reportTotal(report))} />}
          {report.cost && <Stat label="Cost" value={formatCost(report.cost.amount)} note={report.cost.isEstimate ? 'Hermes’s estimate' : 'From the provider'} />}
          {advancedView && <Stat label="Model calls" value={report.calls.toLocaleString()} />}
          {usage.isRefreshing && <ActivityIndicator accessibilityLabel="Refreshing" />}
        </View>
        <UsageChart report={report} period={usage.period} today={usage.today} isAdvanced={advancedView} />
      </Group>
      {advancedView && <Breakdown report={report} />}
    </>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  const theme = useTheme()
  const small = { ...styles.small, color: theme.secondary }
  return (
    <View style={styles.stat} accessible>
      <Text style={small}>{label}</Text>
      <Text style={[styles.number, { color: theme.ink }]} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </Text>
      {note && <Text style={small}>{note}</Text>}
    </View>
  )
}

/** Largest first: the Bot's own reading and writing, then each kind of background work. */
function Breakdown({ report }: { report: UsageReport }) {
  const theme = useTheme()
  const colors = useKindColors()
  const total = reportTotal(report)
  const kinds = usageKinds.map(({ id, title, detail }) => ({ id: id as string, title, detail: id === 'written' && report.main.thinking > 0 ? `${detail} ${formatTokens(report.main.thinking)} of it was thinking.` : (detail as string), tokens: report.main[id], color: colors[id] }))
  const jobs = report.jobs.map((job) => ({ id: job.name, title: jobTitle(job.name), detail: '', tokens: job.tokens, color: theme.secondary }))
  const rows = [...kinds, ...jobs].filter((row) => row.tokens > 0).sort((a, b) => b.tokens - a.tokens)
  return (
    <Group title="Where the Tokens Went" footer={report.jobs.length > 0 ? 'The rest is background work Hermes does beside your chats with a side model. It isn’t split by day, so the chart leaves it out.' : undefined}>
      {rows.map((row) => (
        <Amount key={row.id} label={row.title} detail={row.detail} value={`${formatTokens(row.tokens)} · ${percent(share(row.tokens, total))}`} share={share(row.tokens, total)} color={row.color} />
      ))}
    </Group>
  )
}

/** A name and a number over a bar. */
function Amount({ label, detail, value, share, color }: { label: string; detail?: string; value: string; share: number; color?: string }) {
  const theme = useTheme()
  return (
    <View style={styles.amount} accessible>
      <View style={styles.line}>
        <Text style={[styles.label, { color: theme.ink }]}>{label}</Text>
        <Text style={[styles.value, { color: theme.secondary }]}>{value}</Text>
      </View>
      {detail ? <Text style={[styles.small, { color: theme.secondary }]}>{detail}</Text> : null}
      <Bar share={share} color={color} />
    </View>
  )
}

function ByBot({ usage, gateway }: { usage: UsageOverview; gateway: GatewayModel }) {
  const { advancedView } = useChatPreferences()
  const { push } = usePages()
  const total = reportTotal(usage.combined)
  return (
    <Group
      title="By Bot"
      footer={
        <>
          <Foot>A Bot’s usage covers its chats, routines, helpers and any other apps it talks in. Room replies count toward the Bot that wrote them.</Foot>
          <Notes usage={usage} gateway={gateway} />
        </>
      }
    >
      {usage.bots.map(({ contact, report }) => (
        <Row
          key={contact.id}
          label={contact.name}
          leading={<BotAvatar contact={contact} size={34} showsStatus={false} />}
          detail={
            <View style={styles.under}>
              <Bar share={share(reportTotal(report), total)} color={agentTint(contact.id, contact.tint)} />
            </View>
          }
          value={usageAmount(report, advancedView)}
          speech={`${contact.name}, ${usageAmount(report, advancedView)}, ${percent(share(reportTotal(report), total))} of all tokens`}
          opens
          onPress={() => push({ title: contact.name, name: 'bot_usage', render: () => <OneBot gateway={gateway} id={contact.id} /> })}
        />
      ))}
    </Group>
  )
}

function OneBot({ gateway, id }: { gateway: GatewayModel; id: string }) {
  useModel(gateway)
  const usage = useUsage(gateway)
  const bot = usage.bots.find(({ contact }) => contact.id === id)
  return (
    <PageScroll>
      <Period usage={usage} />
      {bot ? <Report report={bot.report} usage={usage} /> : <Group>{usage.phase === 'loading' ? <Busy label="Loading usage…" /> : <Note>{usage.phase === 'failed' ? `Couldn’t load usage: ${usage.failure}` : `No usage in the last ${usage.period} days.`}</Note>}</Group>}
    </PageScroll>
  )
}

/** What didn't load, and how fresh the numbers are when the gateway is away. */
function Notes({ usage, gateway }: { usage: UsageOverview; gateway: GatewayModel }) {
  return (
    <>
      {usage.problems.map((problem) => (
        <Foot key={problem}>{problem}</Foot>
      ))}
      {gateway.linkState.kind === 'offline' && usage.loadedAt !== null && <Foot>You’re offline. These numbers are from {new Date(usage.loadedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.</Foot>}
    </>
  )
}

/** One group per login, when the gateway reports any. API keys have no such limits. */
function PlanLimits({ gateway }: { gateway: GatewayModel }) {
  const limits = useModel(profileFeatures(gateway).planLimits)
  const theme = useTheme()
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void limits.refresh()
  }, [limits, online])
  const color = (limit: PlanLimit) => (isUsedUp(limit) ? theme.danger : limit.usedPercent >= 90 ? theme.needsYouInk : theme.ink)
  return limits.accounts.map((account) => (
    <Group key={account.id} title={`${account.provider.name} Subscription`} footer={`Used by ${conjunction(account.bots.map((bot) => bot.name))}. The numbers come from ${account.provider.name} through your gateway, and can be a few minutes old.`}>
      {account.provider.limits.map((limit) => (
        <Amount key={limit.label} label={limit.label} value={`${Math.round(limit.usedPercent)}% used${resetWords(limit)}`} share={limit.usedPercent / 100} color={color(limit)} />
      ))}
    </Group>
  ))
}

function resetWords(limit: PlanLimit, now = Date.now()): string {
  if (limit.resetsAt === undefined || limit.resetsAt <= now) return ''
  const minutes = Math.round((limit.resetsAt - now) / 60_000)
  const hours = Math.round(minutes / 60)
  const [count, unit] = minutes < 60 ? ([minutes, 'minute'] as const) : hours < 48 ? ([hours, 'hour'] as const) : ([Math.round(hours / 24), 'day'] as const)
  return ` · resets ${new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' }).format(count, unit)}`
}

const styles = StyleSheet.create({
  totals: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  stat: { flex: 1, gap: 2 },
  number: { fontSize: 24, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  small: { fontSize: 13, lineHeight: 18 },
  amount: { gap: 7, paddingHorizontal: 16, paddingVertical: 12 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  label: { flex: 1, fontSize: 16, lineHeight: 21 },
  value: { flexShrink: 1, fontSize: 14, lineHeight: 19, textAlign: 'right', fontVariant: ['tabular-nums'] },
  under: { paddingTop: 5 }
})
