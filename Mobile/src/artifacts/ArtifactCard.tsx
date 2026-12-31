/** An artifact's card in a chat or a room: what it's called and how it is now. A tap opens it over the whole screen. */
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { artifactIcon } from '@/features/artifacts/artifactIcons'
import { askToFix, putInBox } from '@/features/artifacts/artifactMenu'
import { type CardOf, namedCards, useArtifactCard } from '@/features/artifacts/useArtifactCard'
import type { ShownCard } from '@/features/thread/transcriptRows'
import type { RunLine } from '@/model/artifacts/shown'
import { artifactWords, pageWords, runWords } from '@/model/artifacts/words'
import { profileOf } from '@/model/contact'
import { useHold } from '../chat/hold'
import { usePlace } from '../chat/place'
import { symbolOf } from '../kit/symbols'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { openArtifact } from './ArtifactScreen'

/** The cards of what a turn made. `date`: the message's they're with (ms). */
export function ArtifactCards({ cards, date }: { cards: readonly ShownCard[]; date: number | null }) {
  const { contact } = usePlace()
  // By its place in the turn, so one that gets its name stays the same card.
  return cards.map((card, index) => <Card key={index} profile={profileOf(contact)} card={card} date={date} />)
}

/** The cards a message's own `::artifact` lines name. `author`: the room member who wrote it. */
export function NamedCards({ text, date, author = null }: { text: string; date: number | null; author?: string | null }) {
  const named = namedCards(usePlace(), text, author)
  return named?.cards.map((card) => <Card key={card.id} profile={named.profile} card={card} date={date} />)
}

function Card({ profile, card, date }: { profile: string; card: CardOf; date: number | null }) {
  const theme = useTheme()
  const hold = useHold()
  const place = usePlace()
  const { gateway, contact } = place
  const { id } = card
  const { owner, bot, shown } = useArtifactCard(place, profile, card, date)
  if (!shown) return null
  if (shown.kind === 'deleted') {
    return (
      <View style={[styles.card, styles.gone, { borderColor: theme.border }]}>
        <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{shown.words}</Text>
      </View>
    )
  }
  return (
    <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.pane }]}>
      <Pressable
        {...hold}
        disabled={id === null}
        onPress={() => openArtifact(gateway, contact, profile, id!)}
        accessibilityRole={id === null ? 'text' : 'button'}
        accessibilityLabel={`${shown.name}, ${shown.detail}`}
        accessibilityState={{ busy: shown.mark === 'busy' }}
        style={({ pressed }) => [styles.face, pressed && styles.pressed]}
      >
        <View style={[styles.icon, { backgroundColor: theme.selection }]}>
          <Symbol name={symbolOf(artifactIcon[shown.icon])!} size={20} color={theme.ink} />
        </View>
        <View style={styles.words}>
          <Text numberOfLines={1} style={{ color: theme.ink, fontSize: 16, fontWeight: '600' }}>
            {shown.name}
          </Text>
          <Text numberOfLines={1} style={{ color: theme.secondary, fontSize: 14 }}>
            {shown.detail}
          </Text>
        </View>
        {shown.mark === 'busy' ? <ActivityIndicator size="small" style={styles.busy} /> : shown.mark === 'opens' && <Symbol name="chevron.right" size={13} color={theme.secondary} />}
      </Pressable>
      {shown.mark === 'broken' && (
        <Pressable
          onPress={() => askToFix({ gateway, contact, owner }, { id: id!, name: shown.name }, bot.brokenBy(id!), (words) => putInBox(gateway, contact, words))}
          accessibilityRole="button"
          accessibilityLabel={pageWords.askToFix(owner.name)}
          style={({ pressed }) => [styles.fix, pressed && styles.pressed]}
        >
          <Text style={{ color: theme.newLine, fontSize: 16, fontWeight: '500' }}>{artifactWords.fix}</Text>
        </Pressable>
      )}
    </View>
  )
}

/** What the Bot's routines did to its artifacts, a grey line each. A tap opens the artifact. */
export function RunLines({ lines }: { lines: readonly RunLine[] }) {
  const theme = useTheme()
  const { gateway, contact } = usePlace()
  return lines.map(({ id, routine, name, icon }) => {
    const words = runWords(routine, name)
    return (
      <Pressable key={id} onPress={() => openArtifact(gateway, contact, profileOf(contact), id)} hitSlop={6} accessibilityRole="button" accessibilityLabel={words.all} style={({ pressed }) => [styles.run, pressed && styles.pressed]}>
        <Symbol name={symbolOf(artifactIcon[icon])!} size={15} color={theme.secondary} />
        <Text numberOfLines={2} style={{ flexShrink: 1, color: theme.secondary, fontSize: 14, lineHeight: 19 }}>
          {words.before}
          <Text style={{ color: theme.ink, fontWeight: '500' }}>{words.name}</Text>
        </Text>
      </Pressable>
    )
  })
}

const styles = StyleSheet.create({
  card: { width: 300, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 16, borderCurve: 'continuous' },
  gone: { borderStyle: 'dashed', paddingHorizontal: 14, paddingVertical: 12 },
  face: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 58, padding: 9 },
  icon: { width: 40, height: 40, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1 },
  busy: { transform: [{ scale: 0.8 }] },
  fix: { minWidth: 56, minHeight: 58, alignItems: 'center', justifyContent: 'center', paddingRight: 6 },
  run: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 26, paddingTop: 4 },
  pressed: { opacity: 0.6 }
})
