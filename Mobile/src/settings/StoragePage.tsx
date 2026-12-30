/** Settings › Storage: the room Hermes takes on the gateway's computer, all of it and by Bot, then what Usual Bot keeps on this iPhone. */
import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { describeError } from '@/gateway/errors'
import { fileSizeWords } from '@/lib/fileSize'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { type BotStorage, freeUpRequest, storageKinds, storageProblem, storageWords, useStorage } from '@/model/storage/GatewayStorage'
import { native } from '../../modules/phone-log'
import { BotAvatar } from '../kit/Avatar'
import { confirm, sayProblem } from '../kit/dialogs'
import { Bar, TryAgain } from '../kit/more'
import { type Page, usePages } from '../kit/pages'
import { Busy, Group, Note, PageScroll, Row } from '../kit/rows'
import { copies } from '../phone/copies'
import { useTheme } from '../theme'
import { diagnosticsPage } from './DiagnosticsPage'

export const storagePage: Page = { title: 'Storage', name: 'storage', render: () => <StoragePage /> }

function StoragePage() {
  const gateway = useActiveGateway()
  return (
    <PageScroll>
      {gateway && <OnTheGateway key={gateway.id} gateway={gateway} />}
      <OnThisIPhone />
    </PageScroll>
  )
}

function OnTheGateway({ gateway }: { gateway: GatewayModel }) {
  const storage = useStorage(gateway, profileFeatures(gateway).storage)
  const { push } = usePages()
  const problem = storageProblem(gateway, storage)
  if (problem !== null || storage.phase === 'loading') {
    return (
      <Group title={storageWords.total}>
        {problem === null ? <Busy label={storageWords.measuring} /> : <Note>{problem}</Note>}
        {storage.phase === 'failed' && gateway.linkState.kind === 'online' && <TryAgain run={() => storage.refresh()} />}
      </Group>
    )
  }
  const { total, hermes, botBytes, free } = storage
  return (
    <>
      <Group title={storageWords.total} footer={storage.measuredWords}>
        <Total total={total} bots={botBytes} free={free} />
      </Group>
      <Group title={storageWords.byBot}>
        {storage.bots.map((bot) => (
          <Row
            key={bot.profile}
            label={bot.name}
            leading={bot.contact ? <BotAvatar contact={bot.contact} size={34} showsStatus={false} /> : undefined}
            value={fileSizeWords(bot.bytes)}
            opens
            onPress={() => push({ title: bot.name, name: 'bot_storage', render: () => <OneBot bot={bot} /> })}
          />
        ))}
      </Group>
      <Group title={storageWords.shared}>
        <Row label={storageWords.hermes} detail={storageWords.hermesNote} value={hermes === null ? storageWords.measuring : fileSizeWords(hermes)} />
        <Row label={storageWords.freeUp} tone="accent" onPress={() => askHermes({ message: freeUpRequest })} />
      </Group>
    </>
  )
}

/** The total, and how much of it is the Bots'. */
function Total({ total, bots, free }: { total: number | null; bots: number; free: number | null }) {
  const theme = useTheme()
  const small = [styles.small, { color: theme.secondary }]
  return (
    <View style={styles.total} accessible>
      <View style={styles.line}>
        <Text style={[styles.number, { color: total === null ? theme.secondary : theme.ink }]}>{total === null ? storageWords.measuring : fileSizeWords(total)}</Text>
        {free !== null && <Text style={small}>{fileSizeWords(free)} free</Text>}
      </View>
      <Bar share={total ? bots / total : 0} />
      <Text style={small}>Bots {fileSizeWords(bots)}</Text>
    </View>
  )
}

function OneBot({ bot }: { bot: BotStorage }) {
  return (
    <PageScroll>
      <Group>
        <Row label={storageWords.total} value={fileSizeWords(bot.bytes)} />
      </Group>
      <Group title={storageWords.parts}>
        {bot.parts.map(({ kind, bytes }) => (
          <Row key={kind} label={storageKinds[kind]} value={fileSizeWords(bytes)} />
        ))}
        {bot.parts.length === 0 && <Note>Nothing yet.</Note>}
      </Group>
    </PageScroll>
  )
}

function OnThisIPhone() {
  useModel(copies)
  const { push } = usePages()
  const [isClearing, setClearing] = useState(false)
  const [log, setLog] = useState<number | null>(null)
  useEffect(() => void native?.files().then((files) => setLog(files.reduce((sum, { bytes }) => sum + bytes, 0))), [])
  const bytes = copies.bytes()

  const clear = async () => {
    if (!(await confirm({ title: 'Clear files and pictures?', message: 'They download again when you open them.', action: 'Clear', destructive: true }))) return
    setClearing(true)
    try {
      await copies.clear()
    } catch (error) {
      sayProblem('Not everything was cleared', describeError(error))
    }
    setClearing(false)
  }
  return (
    <Group title="On This iPhone" footer="Clear leaves your messages and drafts.">
      <Row label="Files and Pictures" value={fileSizeWords(bytes)} />
      <Row label={isClearing ? 'Clearing…' : 'Clear'} tone="danger" disabled={isClearing || bytes === 0} onPress={() => void clear()} />
      {log !== null && <Row label="Diagnostics" value={fileSizeWords(log)} opens onPress={() => push(diagnosticsPage)} />}
    </Group>
  )
}

const styles = StyleSheet.create({
  total: { gap: 9, paddingHorizontal: 16, paddingVertical: 14 },
  line: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  number: { fontSize: 24, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  small: { fontSize: 13, lineHeight: 18 }
})
