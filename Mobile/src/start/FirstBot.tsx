/** "I'm new", signed in: "What should it help with?", a first Bot in one tap. How Hermes should reply comes first when it has no model that works. */
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { newBotNote } from '@/features/profile/NewBot'
import { describeError } from '@/gateway/errors'
import { type BotStarter, botStarters, pickStarter } from '@/model/bots/botStarters'
import { createBot, longestBotName, type NewBot } from '@/model/bots/editing'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { botName, botNameProblem } from '@/model/roster/botName'
import { modelSetup } from '@/model/setup/modelSetup'
import { stopwatch, watch } from '@/model/watch/watch'
import { pictureEntries } from '../bots/picture'
import { Button } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import { Menu } from '../kit/Menu'
import { BarButton, type Page, useBar } from '../kit/pages'
import { Foot, Group, Note, PageScroll, TextRow } from '../kit/rows'
import { openChat } from '../navigation'
import { PowerHermes } from '../settings/FreeModel'
import { useTheme } from '../theme'
import { DrawStarter, StarterFace } from './StarterFace'

export const firstBotPage = (gateway: GatewayModel): Page => ({ title: '', name: 'first_bot', render: (close) => <FirstBot gateway={gateway} close={close} /> })

function FirstBot({ gateway, close }: { gateway: GatewayModel; close: () => void }) {
  useModel(gateway)
  const setup = useModel(modelSetup(gateway))
  const online = gateway.linkState.kind === 'online'
  useEffect(() => {
    if (online) void setup.refresh()
  }, [setup, online])
  useBar({ headerLeft: () => null, headerRight: () => <BarButton title="Not Now" onPress={close} /> })
  if (!setup.needsModel) return <Starters gateway={gateway} />
  return (
    <PageScroll>
      <PowerHermes gateway={gateway} />
    </PageScroll>
  )
}

function Starters({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const [starter, setStarter] = useState<BotStarter | null>(null)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  /** Whose face it has, until you choose a picture of your own. */
  const [character, setCharacter] = useState<string | null>(null)
  /** What it's sent with: that face once it's drawn, or yours. */
  const [picture, setPicture] = useState<string | null>(null)
  const [isEditing, setEditing] = useState(false)
  const [isBusy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ bot: NewBot; note: string } | null>(null)
  const typed = botName(name)
  // Once it's being made it's listed, so its own name would read as taken.
  const nameProblem = !isBusy && !made ? botNameProblem(typed, gateway.takenBotNames) : null
  const unavailable = gateway.botEditingUnavailable
  const isLocked = isBusy || made !== null
  const canCreate = starter !== null && !isLocked && nameProblem === null && unavailable === null && name.trim().length <= longestBotName

  const pick = (picked: BotStarter) => {
    const filled = pickStarter(picked, gateway.takenBotNames)
    setStarter(picked)
    setName(filled.name)
    setRole(picked.role)
    setPicture(null)
    setCharacter(filled.character)
    setProblem(null)
  }
  const create = async () => {
    const ms = stopwatch()
    setBusy(true)
    setEditing(false)
    setProblem(null)
    try {
      const bot = await createBot(gateway, typed, role.trim() || null, picture)
      watch('first_bot.made', { ms: ms(), starter: starter?.id, own_picture: character === null, picture: picture !== null, can_reply: bot.canReply })
      const note = newBotNote(bot, typed.title)
      if (note) setMade({ bot, note })
      else return openChat(bot.id, typed.title)
    } catch (error) {
      watch('problem.first_bot', { ms: ms() })
      setProblem(`${typed.title} wasn’t made. ${describeError(error)}`)
    }
    setBusy(false)
  }
  return (
    <PageScroll>
      {character !== null && picture === null && <DrawStarter key={character} character={character} drawn={setPicture} />}
      <View style={styles.top}>
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          What should it help with?
        </Text>
        <Text style={[styles.words, { color: theme.secondary }]}>You can make more Bots later.</Text>
      </View>
      <View style={styles.chips}>
        {botStarters.map((item) => {
          const isOn = item.id === starter?.id
          return (
            <Pressable key={item.id} onPress={() => pick(item)} disabled={isLocked} accessibilityRole="button" accessibilityState={{ selected: isOn, disabled: isLocked }} style={({ pressed }) => [styles.chip, { backgroundColor: isOn ? theme.ink : theme.pane, borderColor: isOn ? theme.ink : theme.border, opacity: pressed ? 0.7 : 1 }]}>
              <Text style={{ color: isOn ? theme.pane : theme.ink, fontSize: 16 }}>{item.title}</Text>
            </Pressable>
          )
        })}
      </View>
      {starter && !isEditing && (
        <View style={[styles.card, { backgroundColor: theme.group }]}>
          <Face character={character} picture={picture} profile={typed.profile} />
          <View style={styles.about}>
            <Text style={[styles.name, { color: theme.ink }]}>{name}</Text>
            {role !== '' && <Text style={[styles.role, { color: theme.secondary }]}>{role}</Text>}
          </View>
          <BarButton title="Edit" label={`Edit ${name}`} disabled={isLocked} onPress={() => setEditing(true)} />
        </View>
      )}
      {starter && isEditing && (
        <>
          <View style={styles.look}>
            <Face character={character} picture={picture} profile={typed.profile} size={84} />
            <Menu
              entries={pictureEntries((chosen) => {
                setCharacter(null)
                setPicture(chosen)
              })}
              label="Choose Picture"
            >
              <Button title="Choose Picture" onPress={() => undefined} />
            </Menu>
          </View>
          <Group footer={name !== '' && nameProblem ? <Foot tone="danger">{nameProblem}</Foot> : undefined}>
            <TextRow label="Name" isHidden value={name} onChangeText={setName} placeholder="Bot name" autoCapitalize="words" autoFocus />
            <TextRow label="Role" isHidden value={role} onChangeText={setRole} placeholder="What it’s for" autoCapitalize="sentences" autoCorrect multiline />
          </Group>
          <Button title="Done" disabled={nameProblem !== null} onPress={() => setEditing(false)} />
        </>
      )}
      {(made || problem || unavailable) && (
        <Group>
          {made ? <Note tone="ink">{made.note}</Note> : problem ? <Note tone="danger">{problem}</Note> : <Note>{unavailable}</Note>}
        </Group>
      )}
      {made ? <Button title="Open Chat" prominent onPress={() => openChat(made.bot.id, typed.title)} /> : <Button title={isBusy ? 'Creating…' : typed.title ? `Create ${typed.title}` : 'Create'} prominent disabled={!canCreate} onPress={() => void create()} />}
    </PageScroll>
  )
}

function Face({ character, picture, profile, size = 58 }: { character: string | null; picture: string | null; profile: string; size?: number }) {
  if (character !== null) return <StarterFace character={character} size={size} />
  return <BotAvatar contact={{ id: profile || 'new', kind: 'agent', activity: 'idle', details: undefined, tint: undefined }} size={size} picture={picture} showsStatus={false} />
}

const styles = StyleSheet.create({
  top: { gap: 4, paddingHorizontal: 16 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: '700', textAlign: 'center' },
  words: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 22, borderWidth: 1 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 22, borderCurve: 'continuous' },
  about: { flex: 1, gap: 2 },
  name: { fontSize: 19, lineHeight: 25, fontWeight: '600' },
  role: { fontSize: 15, lineHeight: 20 },
  look: { alignItems: 'center', gap: 12 }
})
