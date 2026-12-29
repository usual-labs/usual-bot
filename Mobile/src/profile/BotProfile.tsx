/** A Bot's page: who it is, this chat's settings, a row for each of its pages and what it does next. From its chat's name, or a flick to the left. */
import { useHeaderHeight } from '@react-navigation/elements'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { separator } from '@/components/menu'
import { arrangeRows, countWords, switchedOn } from '@/features/profile/ProfileRows'
import { relativeTime } from '@/features/profile/ProfileParts'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { gatewayAllowLists } from '@/model/chat/alwaysAllowList'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useThread } from '@/model/react'
import { routineTitle, soonestRoutines } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { gatewayVaults } from '@/model/vault/vaults'
import { botEntries } from '../bots/editBot'
import { BotAvatar } from '../kit/Avatar'
import { Menu } from '../kit/Menu'
import { SwitchRow, Tile, type TileColor } from '../kit/more'
import { openPage, type Page, useBar, usePages } from '../kit/pages'
import { Group, PageScroll, Row } from '../kit/rows'
import { conjunction } from '../kit/words'
import { navigation } from '../navigation'
import { phoneAccess } from '../phone/access'
import { useBotScreens } from '../screen/ways'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { AlertsSection } from './AlertsSection'
import { AllowedPage } from './AllowedPage'
import { AppsPage } from './AppsPage'
import { BackUp } from './BackUp'
import { chatEntries } from './chatEntries'
import { ChatSection, RunningSection } from './ChatSection'
import { MachinePage } from './MachinePage'
import { PhonePage, phoneSummary } from './PhonePage'
import { RoutinesPage } from './RoutinesPage'
import { SkillsPage } from './SkillsPage'
import { isOnline, useBot, useNow } from './useBot'
import { VaultPage } from './VaultPage'

export function openProfile(gateway: GatewayModel, botId: string) {
  openPage({ title: '', name: 'profile', render: (close) => <BotProfile gateway={gateway} id={botId} close={close} /> })
}

function BotProfile({ gateway, id, close }: { gateway: GatewayModel; id: string; close: () => void }) {
  const contact = useBot(gateway, id)
  // Hidden or deleted, here or on another device, it has no profile to show.
  const isGone = !contact || !gateway.sidebarContacts.some((other) => other.id === contact.id)
  useEffect(() => {
    if (isGone) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it goes
  }, [isGone])
  return contact ? <Profile gateway={gateway} contact={contact} /> : <PageScroll />
}

/** About where its name has gone under the bar, which says it from there. */
const nameGone = 150

/** The ⋯ at a page's top. */
export function MoreMark() {
  return (
    <View style={styles.more}>
      <Symbol name="ellipsis" size={20} color={useTheme().ink} />
    </View>
  )
}

function Profile({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const theme = useTheme()
  const thread = useThread(contact.id)
  const screens = useBotScreens(gateway, contact)
  const routines = useModel(profileFeatures(gateway).routines(contact))
  const online = isOnline(gateway)
  const pages = usePages()
  const entries = botEntries(gateway, contact)
  const last = entries.filter((entry) => entry.kind === 'item' && (entry.label === 'Hide Bot' || entry.label === 'Delete Bot'))
  const locked = gateway.botEditingUnavailable
  const bar = useHeaderHeight()
  const [isAway, setAway] = useState(false)
  useBar({
    title: isAway ? contact.name : '',
    headerRight: () => (
      <Menu entries={[...chatEntries(gateway, contact, thread), separator, ...entries.filter((entry) => !last.includes(entry) && entry !== separator)]} label={`More about ${contact.name}`}>
        <MoreMark />
      </Menu>
    )
  })
  useEffect(() => {
    if (!online) return
    const features = profileFeatures(gateway)
    void features.routines(contact).refresh()
    void features.skills(contact).refresh()
    void features.apps(contact).refresh()
    void gatewayVaults(gateway).vault(contact).refresh()
    void gatewayAllowLists(gateway).list(contact).refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when it opens and each time the gateway comes back
  }, [gateway, contact.id, online])
  const openRoutines = () => pages.push(routinesPage(gateway, contact, routines))
  return (
    <PageScroll onScroll={({ nativeEvent }) => setAway(nativeEvent.contentOffset.y + bar > nameGone)}>
      <View style={styles.top}>
        <BotAvatar contact={{ ...contact, activity: 'idle' }} size={96} />
        <Text style={[styles.name, { color: theme.ink }]} numberOfLines={2} accessibilityRole="header">
          {contact.name}
        </Text>
        <StatusLine gateway={gateway} contact={contact} />
      </View>
      {contact.details?.description ? <About text={contact.details.description} /> : null}
      {thread && <RunningSection thread={thread} />}
      {thread && <ChatSection gateway={gateway} contact={contact} thread={thread} />}
      {screens && (
        <Group>
          <Row label="Computer" value={screens.computer.isWorking ? 'In use' : undefined} leading={<Tile symbol="display" color="indigo" />} opens onPress={screens.computer.press} hint="Watch its screen or take over" />
          <Row label="Browser" value={screens.browser.isWorking ? 'In use' : undefined} leading={<Tile symbol="globe" color="blue" />} opens onPress={screens.browser.press} hint="Watch its browser" />
        </Group>
      )}
      <AlertsSection gateway={gateway} contact={contact} />
      <Pages gateway={gateway} contact={contact} openRoutines={openRoutines} openComputer={() => navigation.navigate('Computer', { id: contact.id, name: contact.name })} />
      <NextUp list={routines} open={openRoutines} />
      <BackUp gateway={gateway} contact={contact} />
      <Group footer={locked ?? 'A hidden Bot keeps working and comes back from Settings › General.'}>
        {last.map((entry) => entry.kind === 'item' && <Row key={entry.label} label={entry.label} tone={entry.destructive ? 'danger' : 'ink'} disabled={entry.disabled} onPress={entry.onSelect} />)}
      </Group>
    </PageScroll>
  )
}

const routinesPage = (gateway: GatewayModel, contact: Contact, list: RoutineList): Page => ({ title: 'Routines', name: 'routines', render: () => <RoutinesPage gateway={gateway} id={contact.id} list={list} /> })

/** A row for each page, with what's in it at a glance; nothing until it has loaded, so a count is never a guess. */
function Pages({ gateway, contact, openRoutines, openComputer }: { gateway: GatewayModel; contact: Contact; openRoutines: () => void; openComputer: () => void }) {
  const features = profileFeatures(gateway)
  const routines = useModel(features.routines(contact))
  const skills = useModel(features.skills(contact))
  const apps = useModel(features.apps(contact))
  const vault = useModel(gatewayVaults(gateway).vault(contact))
  const allowed = useModel(gatewayAllowLists(gateway).list(contact))
  const phone = useModel(phoneAccess)
  const pages = usePages()
  const theme = useTheme()
  const [showsAdvanced, setShowsAdvanced] = useState(false)
  const { advancedView } = useChatPreferences()
  const { id } = contact
  const count = (list: { phase: string }, words: () => string) => (list.phase === 'ready' ? words() : undefined)
  const push = (title: string, name: string, render: Page['render']) => () => pages.push({ title, name, render })
  const rows: Array<{ id: string; title: string; symbol: string; color: TileColor; value?: string; open: () => void }> = [
    { id: 'routines', title: 'Routines', symbol: 'clock.fill', color: 'orange', value: count(routines, () => switchedOn(routines.routines.filter((item) => item.isOn).length, routines.routines.length)), open: openRoutines },
    { id: 'skills', title: 'Skills', symbol: 'book.closed.fill', color: 'blue', value: count(skills, () => countWords(skills.skills.filter((item) => item.enabled).length)), open: push('Skills', 'skills', () => <SkillsPage gateway={gateway} id={id} list={skills} />) },
    { id: 'apps', title: 'Apps', symbol: 'square.grid.2x2.fill', color: 'green', value: count(apps, () => switchedOn(apps.servers.filter((item) => item.enabled).length, apps.servers.length)), open: push('Apps', 'apps', () => <AppsPage gateway={gateway} id={id} list={apps} connectors={features.connectors(contact)} />) },
    { id: 'vault', title: 'Vault', symbol: 'key.fill', color: 'gray', value: count(vault, () => countWords(vault.items.length)), open: push('Vault', 'vault', () => <VaultPage gateway={gateway} id={id} list={vault} />) },
    { id: 'allowed', title: 'Allowed', symbol: 'checkmark.shield.fill', color: 'indigo', value: count(allowed, () => countWords(allowed.rules.length)), open: push('Allowed', 'allowed', () => <AllowedPage gateway={gateway} id={id} />) },
    ...(phone.isAvailable && !gateway.isDemo ? [{ id: 'phone', title: 'Phone', symbol: 'iphone', color: 'pink' as const, value: phoneSummary(phone.choices[profileOf(contact)]), open: push('Phone', 'phone_access', () => <PhonePage gateway={gateway} id={id} />) }] : []),
    { id: 'machine', title: 'Machine', symbol: 'server.rack', color: 'teal', open: push('Machine', 'machine', () => <MachinePage gateway={gateway} id={id} skills={skills} openComputer={openComputer} />) }
  ]
  const { main, folded } = arrangeRows(rows, advancedView)
  const row = ({ id: key, title, symbol, color, value, open }: (typeof rows)[number]) => <Row key={key} label={title} value={value} leading={<Tile symbol={symbol} color={color} />} opens onPress={open} />
  const names = folded.map((item) => item.title)
  return (
    <Group title="Bot">
      {main.map(row)}
      {folded.length > 0 && (
        <Row
          label="Advanced"
          leading={<Tile symbol="gearshape.fill" color="gray" />}
          trailing={<Symbol name={showsAdvanced ? 'chevron.down' : 'chevron.right'} size={13} color={theme.secondary} />}
          speech={`Advanced, ${showsAdvanced ? 'open' : 'closed'}`}
          hint={showsAdvanced ? `Hides ${conjunction(names)}` : conjunction(names)}
          onPress={() => setShowsAdvanced(!showsAdvanced)}
        />
      )}
      {showsAdvanced && folded.map(row)}
    </Group>
  )
}

function NextUp({ list, open }: { list: RoutineList; open: () => void }) {
  const now = useNow(30_000)
  const next = list.phase === 'ready' ? soonestRoutines(list.routines) : []
  if (next.length === 0) return null
  return (
    <Group title="Next Up">
      {next.map((routine) => (
        <SwitchRow key={routine.id} label={routineTitle(routine, list.profile)} detail={routine.nextRun === undefined ? '' : relativeTime(routine.nextRun, now)} isOn={routine.isOn} onChange={(isOn) => list.setOn(isOn, routine)} onPress={open} hint="Opens Routines" />
      ))}
    </Group>
  )
}

/** What the Bot is doing, or why it can't be reached. */
function StatusLine({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const theme = useTheme()
  const { kind } = gateway.linkState
  const needsYou = contact.activity === 'needsYou'
  const words = kind === 'connecting' ? 'Connecting…' : kind === 'offline' ? 'Offline' : contact.activity === 'working' ? 'Working' : needsYou ? 'Needs you' : 'Online'
  return (
    <View style={styles.status} accessible>
      <View style={[styles.dot, { backgroundColor: kind !== 'online' ? theme.secondary : needsYou ? theme.needsYouInk : theme.online }]} />
      <Text style={{ color: theme.secondary, fontSize: 15 }}>{words}</Text>
    </View>
  )
}

/** Cut to three lines until More. */
function About({ text }: { text: string }) {
  const theme = useTheme()
  const [isWhole, setWhole] = useState(false)
  return (
    <Group title="About">
      <View style={styles.about}>
        <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }} numberOfLines={isWhole ? undefined : 3} selectable>
          {text}
        </Text>
        {text.length > 120 && (
          <Pressable onPress={() => setWhole(!isWhole)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: isWhole }}>
            <Text style={{ color: theme.accent, fontSize: 15 }}>{isWhole ? 'Less' : 'More'}</Text>
          </Pressable>
        )}
      </View>
    </Group>
  )
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 6 },
  name: { fontSize: 26, fontWeight: '700', textAlign: 'center', marginTop: 6 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  about: { gap: 4, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'flex-start' },
  more: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' }
})
