/** Messages that match a search, under the chats that do. What this iPhone holds shows at once; the gateway's older ones join as they come. */
import { useEffect } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { authorPrefix, spokenLabel, whenSaid } from '@/features/search/SearchResults'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { messageSearcher } from '@/model/search/MessageSearcher'
import { hitId, isEarlier, type MessageHit, MessageSearch } from '@/model/search/messageSearch'
import { ContactAvatar } from '../kit/Avatar'
import { openChat } from '../navigation'
import { useTheme } from '../theme'

export function MessageResults({ gateway, query, membersOf }: { gateway: GatewayModel; query: string; membersOf: (contact: Contact) => Contact[] }) {
  const theme = useTheme()
  const searcher = messageSearcher(gateway)
  useModel(searcher.gatewaySearch)
  useEffect(() => searcher.lookUp(query), [searcher, query])
  useEffect(() => () => searcher.lookUp(''), [searcher])
  if (MessageSearch.parse(query) === null) return null

  const status = searcher.status(query)
  const shown = searcher.hits(query).flatMap((hit) => {
    const contact = gateway.contact(hit.contactId)
    return contact ? [{ hit, contact }] : []
  })
  const open = (hit: MessageHit, contact: Contact) => {
    // One the gateway found isn't loaded here: open the chat, load it, then go to it.
    if (isEarlier(hit)) openChat(contact.id, contact.name)
    void searcher.finder.show(hit, searcher, (item) => openChat(contact.id, contact.name, item))
  }
  return (
    <View style={styles.results}>
      <Text style={[styles.heading, { color: theme.ink }]} accessibilityRole="header">
        Messages
      </Text>
      {!shown.length && status !== 'searching' && <Text style={[styles.words, { color: theme.secondary }]}>No messages match “{query.trim()}”</Text>}
      {shown.map(({ hit, contact }) => (
        <Pressable key={hitId(hit)} onPress={() => open(hit, contact)} accessibilityRole="button" accessibilityLabel={spokenLabel(hit, contact.name)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.selection }]}>
          <ContactAvatar contact={contact} members={membersOf(contact)} size={44} showsStatus={false} />
          <View style={styles.said}>
            <View style={styles.line}>
              <Text style={[styles.name, { color: theme.ink }]} numberOfLines={1}>
                {contact.name}
              </Text>
              <Text style={{ color: theme.secondary, fontSize: 14 }}>{whenSaid(hit)}</Text>
            </View>
            <Snippet hit={hit} />
          </View>
        </Pressable>
      ))}
      {status === 'searching' && (
        <View style={styles.status}>
          <ActivityIndicator />
          <Text style={{ color: theme.secondary, fontSize: 14 }}>Searching older messages on the gateway…</Text>
        </View>
      )}
      {status !== 'searching' && status !== 'idle' && <Text style={[styles.words, { color: theme.secondary }]}>Not connected, so only messages on this iPhone are searched.</Text>}
    </View>
  )
}

/** Who wrote it and the words around the match, which is in bold. */
function Snippet({ hit }: { hit: MessageHit }) {
  const theme = useTheme()
  const parts: Array<{ text: string; isMatch: boolean }> = [{ text: authorPrefix(hit), isMatch: false }]
  let at = 0
  for (const { start, end } of hit.matches) {
    if (start < at) continue
    parts.push({ text: hit.snippet.slice(at, start), isMatch: false }, { text: hit.snippet.slice(start, end), isMatch: true })
    at = end
  }
  parts.push({ text: hit.snippet.slice(at), isMatch: false })
  return (
    <Text style={{ color: theme.secondary, fontSize: 15.5, lineHeight: 20 }} numberOfLines={1}>
      {parts.map(({ text, isMatch }, index) => (
        <Text key={index} style={isMatch && { color: theme.ink, fontWeight: '600' }}>
          {text}
        </Text>
      ))}
    </Text>
  )
}

const styles = StyleSheet.create({
  results: { paddingTop: 12, paddingBottom: 24 },
  heading: { fontSize: 17, fontWeight: '600', paddingHorizontal: 16, paddingVertical: 8 },
  words: { fontSize: 15.5, lineHeight: 21, paddingHorizontal: 16, paddingVertical: 8 },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  said: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flex: 1, fontSize: 17, fontWeight: '500' },
  status: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 }
})
