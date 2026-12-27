/** Nous's free model, when Hermes offers it, and "How should Hermes reply?" for someone new. Usual Bot never claims it: Hermes does that where it runs. */
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { freeModelLimits, type ModelSetup, modelSetup } from '@/model/setup/modelSetup'
import { watch } from '@/model/watch/watch'
import { Button } from '../Controls'
import { confirm } from '../kit/dialogs'
import { RowButton } from '../kit/more'
import { openSheet } from '../kit/pages'
import { Group, Note, Row } from '../kit/rows'
import { openSignInPage } from '../profile/signInPage'
import { useTheme } from '../theme'
import { modelsPage } from './ModelsPage'

function useSwitch(setup: ModelSetup) {
  const [isSaving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const use = async () => {
    if (!(await confirm({ title: 'Use the free model for your main Bot and new Bots?', message: 'Bots with a model of their own keep it.', action: 'Use Free Model' }))) return
    setSaving(true)
    setProblem(null)
    const result = await setup.useFreeModel()
    watch('model.free', { how: result.kind })
    if (result.kind === 'failed') setProblem(`Couldn’t switch to the free model: ${result.message}`)
    setSaving(false)
  }
  return { isSaving, problem, use: () => void use() }
}

export function FreeModelGroup({ setup, online }: { setup: ModelSetup; online: boolean }) {
  const { isSaving, problem, use } = useSwitch(setup)
  const free = setup.freeModel
  if (!free) return null
  return (
    <Group title="Free Model" footer={freeModelLimits}>
      <Row label={free.label} detail={free.model} value={setup.usesFreeModel ? 'In use' : undefined} />
      {!setup.usesFreeModel && <Row label="Use Free Model…" tone="accent" isBusy={isSaving} disabled={!online || isSaving} onPress={use} />}
      {free.check && !setup.isDemo && <Row label="Nous wants a quick check in your browser." trailing={<RowButton title="Open Check" disabled={!online} onPress={() => openSignInPage(false)(free.check)} />} />}
      {problem && <Note tone="danger">{problem}</Note>}
    </Group>
  )
}

/** "I'm new", while Hermes has no model that works (`setup.needsModel`): the free model first, and a key instead. */
export function PowerHermes({ gateway }: { gateway: GatewayModel }) {
  const theme = useTheme()
  const setup = useModel(modelSetup(gateway))
  const { isSaving, problem, use } = useSwitch(setup)
  const free = setup.freeModel
  const online = gateway.linkState.kind === 'online'
  return (
    <>
      <View style={styles.top}>
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          How should Hermes reply?
        </Text>
        <Text style={[styles.words, { color: theme.secondary }]}>Hermes needs a model before your Bot can answer.</Text>
      </View>
      {free && (
        <Group title="Free Model" footer={freeModelLimits}>
          <Row label={free.label} detail={free.model} />
        </Group>
      )}
      {(problem || !online) && (
        <Group>
          {problem && <Note tone="danger">{problem}</Note>}
          {!online && <Note>You’re offline. You can do this when Hermes is back.</Note>}
        </Group>
      )}
      <View style={styles.buttons}>
        {free && <Button title={isSaving ? 'Switching…' : 'Use Free Model'} prominent disabled={!online || isSaving} onPress={use} />}
        <Button title={free ? 'Add a Key Instead' : 'Add a Key'} prominent={!free} onPress={() => openSheet(modelsPage(gateway))} />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  top: { gap: 4, paddingHorizontal: 16 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: '700', textAlign: 'center' },
  words: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  buttons: { gap: 10 }
})
