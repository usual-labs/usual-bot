/** What the Bot runs on: a still of its computer when it has one, its profile and model, and the gateway. */
import { Image } from 'expo-image'
import { useEffect, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { skillsOn } from '@/features/profile/MachinePage'
import { modelName } from '@/model/chat/modelName'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useApp } from '@/model/react'
import { screenStill } from '@/model/screen/screenStill'
import type { SkillList } from '@/model/skills/SkillList'
import { Group, PageScroll, Row } from '../kit/rows'
import { phoneHub } from '../screen/ways'
import { isOnline, useBot } from './useBot'

export function MachinePage({ gateway, id, skills, openComputer }: { gateway: GatewayModel; id: string; skills: SkillList; openComputer: () => void }) {
  const contact = useBot(gateway, id)
  const usable = skillsOn(useModel(skills))
  const online = isOnline(gateway)
  useEffect(() => {
    if (online) void gateway.loadDetails()
  }, [gateway, online])
  const { details, linkState } = gateway
  const status = linkState.kind === 'connecting' ? 'Connecting…' : linkState.kind === 'offline' ? 'Offline' : details?.isHealthy === false ? 'Connected, some parts need attention' : 'Connected'
  return (
    <PageScroll>
      {contact && !gateway.isDemo && <Computer gateway={gateway} contact={contact} open={openComputer} />}
      <Group title="Bot">
        {fact('Profile', contact?.details?.profile)}
        {fact('Model', contact?.details?.model && modelName(contact.details.model))}
        {fact('Provider', contact?.details?.provider)}
        {fact('Skills', usable === null ? null : String(usable))}
      </Group>
      <Group title="Gateway" footer="Its model, skills and tools are set in the Hermes app.">
        {fact('Address', gateway.summary.address)}
        {fact('Version', details?.version)}
        {fact('Status', status)}
        {fact('Signed in as', details?.account)}
      </Group>
    </PageScroll>
  )
}

const fact = (label: string, value: string | null | undefined) => (value ? <Row key={label} label={label} value={value} /> : null)

/** The still, read again every 15 seconds while it's in sight; it opens the live screen. */
function Computer({ gateway, contact, open }: { gateway: GatewayModel; contact: Contact; open: () => void }) {
  const app = useApp()
  const screen = useModel(useMemo(() => phoneHub(app).screen(gateway, contact), [app, gateway, contact]))
  const still = useModel(useMemo(() => screenStill(screen, () => gateway.onlineLink), [screen, gateway]))
  const online = isOnline(gateway)
  useEffect(() => {
    if (online && (screen.status === null || still.offersStill === null)) void still.refreshWithStill()
  }, [online, screen, still])
  const isThere = screen.hasScreen && still.offersStill === true
  useEffect(() => {
    if (!isThere) return
    still.shown(true)
    return () => still.shown(false)
  }, [isThere, still])
  if (!isThere) return null
  return (
    <Group title="Computer" footer="Tap the picture to watch live or take over.">
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${contact.name}’s Computer`} accessibilityHint={`${still.note ?? 'Picture of the screen'}. Opens the live screen.`} style={styles.still}>
        {still.still && <Image source={still.still} style={[styles.picture, !still.isCurrent && styles.old]} contentFit="contain" />}
        {still.note && (
          <View style={styles.note}>
            <Text style={styles.words}>{still.note}</Text>
          </View>
        )}
      </Pressable>
    </Group>
  )
}

const styles = StyleSheet.create({
  still: { height: 200, backgroundColor: '#000000' },
  picture: { flex: 1 },
  old: { opacity: 0.5 },
  note: { position: 'absolute', left: 10, bottom: 10, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  words: { color: '#ffffff', fontSize: 13, fontWeight: '500' }
})
