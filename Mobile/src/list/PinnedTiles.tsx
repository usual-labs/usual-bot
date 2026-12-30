/** The pinned chats over the list: a large picture over the name for each, in centred rows, in the order you put them. */
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { rowSpeech } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import { unreadMarks } from '@/model/sidebar/unreadMarks'
import { AvatarBadge, ContactAvatar, UnreadBadge } from '../kit/Avatar'
import { heldForMenu, Menu, type MenuEntry } from '../kit/Menu'
import { useTheme } from '../theme'

const avatar = 88
const space = 8

/** How many tiles a row of `width` takes, and how wide each is. */
export function fitTiles(count: number, width: number): { perRow: number; tile: number } {
  const perRow = Math.max(1, Math.min(count, Math.floor((width + space) / (104 + space))))
  return { perRow, tile: Math.max(0, Math.min(140, (width - (perRow - 1) * space) / perRow)) }
}

export function PinnedTiles({ contacts, membersOf, menu, onOpen }: { contacts: Contact[]; membersOf: (contact: Contact) => Contact[]; menu: (contact: Contact) => MenuEntry[]; onOpen: (contact: Contact) => void }) {
  const theme = useTheme()
  const [width, setWidth] = useState(360)
  const { perRow, tile } = fitTiles(contacts.length, width)
  const rows = Array.from({ length: Math.ceil(contacts.length / perRow) }, (_, row) => contacts.slice(row * perRow, (row + 1) * perRow))
  // On the circle's edge, which is this far in from the picture's corner.
  const inward = avatar * 0.146 - 9
  return (
    <View style={styles.tiles} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width - 32)}>
      {rows.map((row, index) => (
        <View key={index} style={styles.row}>
          {row.map((contact) => (
            <Menu key={contact.id} entries={menu(contact)} holds corner={22} onPress={() => onOpen(contact)} style={{ width: tile }}>
              <Pressable {...heldForMenu} onPress={() => onOpen(contact)} accessibilityRole="button" accessibilityLabel={rowSpeech(contact, '', null)} style={({ pressed }) => [styles.tile, pressed && { backgroundColor: theme.selection }]}>
                <View>
                  <ContactAvatar contact={contact} members={membersOf(contact)} size={avatar} showsStatus={false} />
                  <View style={{ position: 'absolute', right: inward, bottom: inward }}>
                    <AvatarBadge rim={unreadMarks(contact, true).rim} />
                  </View>
                </View>
                <Name contact={contact} width={tile - 8} />
              </Pressable>
            </Menu>
          ))}
        </View>
      ))}
    </View>
  )
}

/** The name, with what's unread after it. Bold while there's any, unless that would cut a name that fits as it is. */
function Name({ contact, width }: { contact: Contact; width: number }) {
  const theme = useTheme()
  const [boldWidth, setBoldWidth] = useState(0)
  const { besideName, nameIsBold } = unreadMarks(contact, true)
  const [badge, setBadge] = useState(0)
  const fits = boldWidth > 0 && boldWidth + (badge > 0 ? badge + space / 2 : 0) <= width
  return (
    <View style={styles.line}>
      {nameIsBold && (
        // Never seen: how wide the name is in bold.
        <View style={styles.ruler} accessibilityElementsHidden>
          <Text style={[styles.name, styles.bold]} onLayout={({ nativeEvent }) => setBoldWidth(nativeEvent.layout.width)}>
            {contact.name}
          </Text>
        </View>
      )}
      <Text style={[styles.name, nameIsBold && fits && styles.bold, { color: theme.ink }]} numberOfLines={1}>
        {contact.name}
      </Text>
      {besideName && (
        <View onLayout={({ nativeEvent }) => setBadge(nativeEvent.layout.width)}>
          <UnreadBadge count={contact.unreadCount} isMarked={besideName === 'dot'} />
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  tiles: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14, gap: space },
  row: { flexDirection: 'row', justifyContent: 'center', gap: space },
  tile: { alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingVertical: 8, borderRadius: 22, borderCurve: 'continuous' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space / 2, alignSelf: 'stretch' },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 20 },
  bold: { fontWeight: '600' },
  // Wider than any name, so the name isn't cut or wrapped as it's measured.
  ruler: { position: 'absolute', width: 1000, flexDirection: 'row', opacity: 0 }
})
