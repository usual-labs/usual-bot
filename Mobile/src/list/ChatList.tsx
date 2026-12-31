/**
 * Every Bot and room of the gateway in use: what waits on you, the pinned ones as tiles, the rest in
 * their sections by newest message, and last the snoozed. A search lists its matches together, and
 * the messages that match under them.
 */
import { useIsFocused } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { emptyListText, linkStatusText, offersTryAgain } from '@/gateway/linkStatus'
import { contactMatches } from '@/features/sidebar/chatOrder'
import { useWorthDoingCount } from '@/features/settings/gateway/WorthDoingRow'
import { rowMenuEntries } from '@/features/sidebar/rowMenu'
import { filterEntries } from '@/features/sidebar/SidebarFilter'
import { sectionSpeech } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway, useSections } from '@/model/react'
import { type SidebarBlock, unassignedBlockId } from '@/model/sidebar/blocks'
import { findUnreadJump, unreadFilterShows, unreadJumpSpeech, unreadOnly, useUnreadOnly } from '@/model/sidebar/unread'
import { Button, PlainButton } from '../Controls'
import { UnreadBadge } from '../kit/Avatar'
import { sayProblem } from '../kit/dialogs'
import { heldForMenu, Menu } from '../kit/Menu'
import { useTapAway } from '../kit/tapAway'
import { openChat } from '../navigation'
import { openSettings } from '../settings/Settings'
import type { Screens } from '../screens'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { useAskToUpdate } from '../updates'
import { noteOpening } from '../watch/opening'
import { ChatRow } from './ChatRow'
import { CrashCard } from './CrashCard'
import { GatewayCards } from './GatewayCards'
import { renameSection, sectionMenu } from './menus'
import { LinkPill } from './LinkPill'
import { MessageResults } from './MessageResults'
import { newEntries } from './newEntries'
import { PinnedTiles } from './PinnedTiles'
import { WaitingEntry } from './Waiting'

const snoozedId = 'snoozed'
/** The search field iOS keeps at the foot of the list, over whatever is there, and a gap. */
const searchBar = 54

type Item = { key: string } & ({ kind: 'tiles'; contacts: Contact[] } | { kind: 'heading'; block: SidebarBlock; title: string; isFolded: boolean } | { kind: 'none' } | { kind: 'chat'; contact: Contact })

export function ChatList({ navigation, onDemo }: NativeStackScreenProps<Screens, 'Chats'> & { onDemo: (shows: boolean) => void }) {
  const gateway = useActiveGateway()
  const theme = useTheme()
  const [query, setQuery] = useState('')

  useLayoutEffect(() => {
    navigation.setOptions({
      headerSearchBarOptions: { placeholder: 'Search', hideWhenScrolling: false, autoCapitalize: 'none', onChangeText: ({ nativeEvent }) => setQuery(nativeEvent.text), onCancelButtonPress: () => setQuery('') },
      // No title, as the whole screen says what it is: the gateway's state goes there when it isn't up.
      headerTitle: () => gateway && <LinkPill gateway={gateway} onPress={() => openSettings(onDemo)} />,
      headerLeft: () => <SettingsButton gateway={gateway} onPress={() => openSettings(onDemo)} />,
      headerRight: () => gateway && <TopButtons gateway={gateway} />
    })
  }, [navigation, onDemo, gateway])

  if (!gateway) return <View style={[styles.screen, { backgroundColor: theme.pane }]} />
  return <Chats gateway={gateway} query={query} />
}

function Chats({ gateway, query }: { gateway: GatewayModel; query: string }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const isFocused = useIsFocused()
  const tapAway = useTapAway()
  useSections()
  const filter = useUnreadOnly()
  const [showsSnoozed, setShowsSnoozed] = useState(false)
  const [visible, setVisible] = useState<Set<string>>(new Set())
  const list = useRef<FlatList<Item>>(null)
  const seen = useCallback(({ viewableItems }: { viewableItems: Array<{ key: string }> }) => setVisible(new Set(viewableItems.map(({ key }) => key))), [])

  const { sections } = gateway
  const contacts = gateway.sidebarContacts
  const byId = new Map([...gateway.hiddenBots, ...contacts].map((contact) => [contact.id, contact]))
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? [])
  const isSearching = query.trim() !== ''
  useAskToUpdate(isFocused && !isSearching)
  const isFiltering = filter.on && !isSearching
  const kept = isFiltering ? contacts.filter((contact) => unreadFilterShows(contact, null)) : contacts
  const found = isSearching ? sections.ordered(contacts.filter((contact) => contactMatches(contact, query))) : []
  const hasHeadings = sections.sections.length > 0 && !isSearching
  const blocks = isFiltering ? sections.blocks(kept) : gateway.blocks
  const snoozed = isSearching ? [] : kept.filter((contact) => contact.snoozedUntil !== undefined).sort((a, b) => a.snoozedUntil! - b.snoozedUntil!)
  // Every pinned chat in its order, shown or not: a move among fewer would drop the others to the end.
  const pinned = sections.ordered(contacts.filter((contact) => contact.isPinned)).map((contact) => contact.id)

  const items: Item[] = found.map((contact) => ({ kind: 'chat', key: contact.id, contact }))
  if (!isSearching) {
    for (const block of blocks) {
      if (block.isPinned) items.push({ kind: 'tiles', key: 'pinned', contacts: block.contacts })
      else {
        // The Unread filter leaves empty sections out.
        if (!block.contacts.length && (isFiltering || !hasHeadings)) continue
        const isFolded = hasHeadings && sections.isFolded(block.id)
        if (hasHeadings) items.push({ kind: 'heading', key: `heading:${block.id}`, block, title: block.section?.name ?? 'Other', isFolded })
        if (isFolded) continue
        if (!block.contacts.length) items.push({ kind: 'none', key: `none:${block.id}` })
        items.push(...block.contacts.map((contact): Item => ({ kind: 'chat', key: contact.id, contact })))
      }
    }
    if (snoozed.length) {
      const block: SidebarBlock = { id: snoozedId, section: null, contacts: snoozed, isPinned: false, needsYou: false, unreadCount: snoozed.reduce((sum, contact) => sum + contact.unreadCount, 0), hasMarkedUnread: snoozed.some((contact) => contact.isMarkedUnread) }
      items.push({ kind: 'heading', key: `heading:${snoozedId}`, block, title: 'Snoozed', isFolded: !showsSnoozed })
      if (showsSnoozed) items.push(...snoozed.map((contact): Item => ({ kind: 'chat', key: contact.id, contact })))
    }
  }
  const rows = items.flatMap((item) => (item.kind === 'chat' ? [item.contact] : []))
  const jump = isSearching ? null : findUnreadJump(rows, visible)

  const open = (contact: Contact) => {
    noteOpening(contact.id)
    openChat(contact.id, contact.name)
  }
  const newSection = (contact: Contact) => void renameSection(gateway, sections.create(contact))
  const menuOf = (contact: Contact, order: string[]) => rowMenuEntries({ gateway, contact, pinned: order, newSection, failed: (problem) => sayProblem('Couldn’t change that chat', problem), removed: () => undefined })

  return (
    <View style={[styles.screen, { backgroundColor: theme.pane }]}>
      <FlatList
        ref={list}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onScroll={tapAway.moved}
        {...tapAway.touches}
        data={items}
        keyExtractor={(item) => item.key}
        initialNumToRender={14}
        onViewableItemsChanged={seen}
        viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
        onScrollToIndexFailed={({ index, averageItemLength }) => list.current?.scrollToOffset({ offset: index * averageItemLength, animated: true })}
        ListHeaderComponent={
          isSearching ? undefined : (
            <>
              {!gateway.isDemo && <CrashCard />}
              <GatewayCards gateway={gateway} />
              <WaitingEntry gateway={gateway} />
              {isFiltering && kept.length > 0 && <FilterBar />}
            </>
          )
        }
        ListEmptyComponent={isSearching ? <Text style={[styles.empty, { color: theme.secondary }]}>No chats match “{query.trim()}”</Text> : isFiltering && contacts.length > 0 ? <NoUnread /> : <NoChats gateway={gateway} />}
        ListFooterComponent={<View style={{ paddingBottom: insets.bottom + 64 }}>{isSearching && <MessageResults gateway={gateway} query={query} membersOf={membersOf} />}</View>}
        renderItem={({ item }) => {
          if (item.kind === 'tiles') return <PinnedTiles contacts={item.contacts} membersOf={membersOf} menu={(contact) => menuOf(contact, pinned)} onOpen={open} />
          if (item.kind === 'none') return <Text style={[styles.none, { color: theme.secondary }]}>Touch and hold a chat to move it here</Text>
          if (item.kind === 'chat') return <ChatRow gateway={gateway} contact={item.contact} members={membersOf(item.contact)} menu={menuOf(item.contact, [])} onOpen={() => open(item.contact)} />
          const { block, title, isFolded } = item
          return <Heading gateway={gateway} block={block} title={title} isFolded={isFolded} toggle={() => (block.id === snoozedId ? setShowsSnoozed(!showsSnoozed) : sections.toggleFolded(block.id || unassignedBlockId))} />
        }}
      />
      <View style={[styles.foot, { bottom: insets.bottom + searchBar }]} pointerEvents="box-none">
        {jump && (
          <PlainButton
            onPress={() => list.current?.scrollToIndex({ index: items.findIndex(({ key }) => key === jump.target), viewPosition: 0.5, animated: true })}
            accessibilityRole="button"
            accessibilityLabel={unreadJumpSpeech(jump)}
            style={[styles.pill, { backgroundColor: theme.newLine }]}
          >
            <Symbol name={jump.isBelow ? 'arrow.down' : 'arrow.up'} size={13} color="#ffffff" />
            <Text style={styles.pillWords}>{jump.count} unread</Text>
          </PlainButton>
        )}
      </View>
    </View>
  )
}

function Heading({ gateway, block, title, isFolded, toggle }: { gateway: GatewayModel; block: SidebarBlock; title: string; isFolded: boolean; toggle: () => void }) {
  const theme = useTheme()
  const row = (
    <PlainButton {...(block.section && heldForMenu)} onPress={toggle} accessibilityRole="button" accessibilityLabel={`${title}, ${sectionSpeech(block, isFolded)}`} accessibilityState={{ expanded: !isFolded }} style={[styles.heading, { backgroundColor: theme.pane }]}>
      <Text style={{ color: theme.secondary, fontSize: 17 }} numberOfLines={1}>
        {title}
      </Text>
      <Symbol name={isFolded ? 'chevron.right' : 'chevron.down'} size={13} color={theme.secondary} />
      <View style={styles.space} />
      {isFolded && (block.needsYou ? <View style={[styles.needsYou, { backgroundColor: theme.needsYouInk }]} /> : <UnreadBadge count={block.unreadCount} isMarked={block.hasMarkedUnread} />)}
    </PlainButton>
  )
  return block.section ? (
    <Menu entries={sectionMenu(gateway, block.section)} holds onPress={toggle}>
      {row}
    </Menu>
  ) : (
    row
  )
}

function FilterBar() {
  const theme = useTheme()
  return (
    <View style={styles.bar}>
      <Symbol name="line.3.horizontal.decrease" size={15} color={theme.secondary} />
      <Text style={{ flex: 1, color: theme.secondary, fontSize: 15 }}>Unread only</Text>
      <PlainButton onPress={() => unreadOnly.set(false)} hitSlop={10} accessibilityRole="button">
        <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '600' }}>Show All</Text>
      </PlainButton>
    </View>
  )
}

function NoUnread() {
  const theme = useTheme()
  return (
    <View style={styles.nothing}>
      <Symbol name="checkmark.circle" size={34} color={theme.secondary} />
      <Text style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }}>No Unread Chats</Text>
      <Text style={{ color: theme.secondary, fontSize: 15 }}>You’ve read everything.</Text>
      <Button title="Show All Chats" onPress={() => unreadOnly.set(false)} />
    </View>
  )
}

function NoChats({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const { linkState } = gateway
  const isLoading = !gateway.isDemo && linkState.kind === 'online' && gateway.rosterReads === 0
  return (
    <View style={styles.nothing}>
      <Text style={[styles.empty, { color: theme.secondary }]}>{gateway.rosterProblem ?? (isLoading ? 'Loading your Bots…' : emptyListText(linkState))}</Text>
      {offersTryAgain(linkState) && <Button title="Try Again" onPress={() => gateway.reconnect()} />}
    </View>
  )
}

/** The gear, with how the connection is on it and how many things are worth doing on the gateway. */
function SettingsButton({ gateway, onPress }: { gateway: GatewayModel | null; onPress: () => void }) {
  const theme = useTheme()
  // The bar draws it once: it follows the link itself.
  const state = useModel(gateway)?.linkState
  const worthDoing = useWorthDoingCount(gateway)
  const color = !state || state.kind === 'online' ? theme.online : state.kind === 'connecting' ? theme.needsYouInk : theme.danger
  return (
    <PlainButton onPress={onPress} accessibilityRole="button" accessibilityLabel="Settings" accessibilityValue={{ text: [state && linkStatusText(state), worthDoing > 0 && `${worthDoing} thing${worthDoing === 1 ? '' : 's'} worth doing`].filter(Boolean).join(', ') }} hitSlop={8} style={styles.top}>
      <Symbol name="gearshape" size={22} color={theme.ink} />
      <View style={[styles.link, { backgroundColor: color, borderColor: theme.pane }]} />
      {worthDoing > 0 && (
        <View style={[styles.worth, { backgroundColor: theme.worthDoing }]}>
          <Text style={styles.worthWords} allowFontScaling={false}>
            {worthDoing > 99 ? '99+' : worthDoing}
          </Text>
        </View>
      )}
    </PlainButton>
  )
}

function TopButtons({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const { on } = useUnreadOnly()
  return (
    <View style={styles.tops}>
      <Menu entries={filterEntries(gateway)} label={`Filter, ${on ? 'unread only' : 'all chats'}`}>
        <View style={styles.top}>
          <Symbol name={on ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease.circle'} size={22} color={theme.ink} />
        </View>
      </Menu>
      <Menu entries={newEntries(gateway)} label="New">
        <View style={styles.top}>
          <Symbol name="plus" size={22} color={theme.ink} />
        </View>
      </Menu>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  empty: { fontSize: 16, lineHeight: 22, textAlign: 'center', paddingHorizontal: 32, paddingVertical: 24 },
  none: { fontSize: 15, paddingHorizontal: 16, paddingVertical: 10 },
  nothing: { alignItems: 'center', gap: 10, paddingVertical: 32 },
  foot: { position: 'absolute', left: 16, right: 16, gap: 8 },
  heading: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  space: { flex: 1 },
  needsYou: { width: 12, height: 12, borderRadius: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  pill: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 5, height: 34, borderRadius: 17, paddingHorizontal: 14 },
  pillWords: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  tops: { flexDirection: 'row', gap: 6 },
  top: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  worth: { position: 'absolute', right: -1, top: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  worthWords: { color: '#111111', fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  link: { position: 'absolute', right: 3, bottom: 3, width: 10, height: 10, borderRadius: 5, borderWidth: 2 }
})
