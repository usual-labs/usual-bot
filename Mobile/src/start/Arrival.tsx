/** "Scout and Penny are here": once an import's Bots are. Their routines wait, paused, until you turn them on, and what couldn't come over goes to the main Bot. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { arrivalNames, type BringOverArrival, finishBringOver, pausedRoutines, turnOnRoutines, welcomeArrivals } from '@/model/bringOver/bringingOver'
import { rebuildLeftBehindMessage } from '@/model/bringOver/bringOverSource'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import type { Observable } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { watch } from '@/model/watch/watch'
import { Form } from '../kit/Form'
import { RowButton } from '../kit/more'
import type { Page } from '../kit/pages'
import { Foot, Group, Row } from '../kit/rows'
import { openChat } from '../navigation'
import { useTheme } from '../theme'
import { Faces } from './YoureIn'

export const arrivalPage = (gateway: GatewayModel, arrival: BringOverArrival): Page => ({ title: `${arrivalNames(arrival)} are here`, name: 'bring_over_arrival', render: () => <Arrival gateway={gateway} arrival={arrival} /> })

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

function useModels(models: Observable[]) {
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = models.map((model) => model.subscribe(listener))
      return () => stops.forEach((stop) => stop())
    },
    [models]
  )
  useSyncExternalStore(subscribe, () => models.map((model) => model.snapshot()).join())
}

function Arrival({ gateway, arrival: { moving, bots } }: { gateway: GatewayModel; arrival: BringOverArrival }) {
  const theme = useTheme()
  const lists = useMemo(() => bots.map((bot) => profileFeatures(gateway).routines(bot)), [gateway, bots])
  useModels(lists)
  const [isOn, setOn] = useState(false)
  useEffect(() => void welcomeArrivals(gateway, bots), [gateway, bots])
  const paused = pausedRoutines(gateway, bots).length
  const first = bots[0]
  const turnOn = () => {
    watch('bring_over.routines_on', { count: turnOnRoutines(gateway, bots) })
    setOn(true)
  }
  // Finishing closes this.
  const ask = () => {
    finishBringOver(gateway)
    askHermes({ message: rebuildLeftBehindMessage(moving.bots, moving.leftBehind) })
  }
  return (
    <Form action={first ? { title: `Open ${first.name}`, isEnabled: true, run: () => openChat(first.id, first.name) } : null}>
      <View style={styles.top}>
        <Faces bots={bots.slice(0, 4)} size={56} />
        <Text style={[styles.words, { color: theme.secondary }]}>{`With ${plural(moving.notes, 'note')}, ${plural(moving.skills, 'skill')} and ${plural(moving.routines, 'routine')}.`}</Text>
      </View>
      {(isOn || paused > 0 || moving.leftBehind.length > 0) && (
        <Group>
          {isOn ? (
            <Row label="Routines are on" detail="They run here now" symbol="checkmark.circle" />
          ) : (
            paused > 0 && <Row label={paused === 1 ? '1 routine is paused' : `${paused} routines are paused`} detail="Turn them on once Grok Bot’s are off" symbol="clock" trailing={<RowButton title="Turn On" label="Turn on the routines that came over" onPress={turnOn} />} />
          )}
          {moving.leftBehind.length > 0 && <Row label={`${moving.leftBehind.length} couldn’t come over`} detail={moving.leftBehindLine} symbol="arrow.left.arrow.right" trailing={<RowButton title="Ask Hermes" label="Ask Hermes to rebuild them here" onPress={ask} />} />}
        </Group>
      )}
      {lists.map((list) => list.problem && <Foot key={list.profile} tone="danger">{list.problem}</Foot>)}
    </Form>
  )
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 12 },
  words: { fontSize: 15, lineHeight: 21, textAlign: 'center' }
})
