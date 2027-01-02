/** Settings › Labs › Shade long replies: long replies with what matters dark and the rest faded, scored with the person's own key. The Mac's has the number of shades too (`chat/shade.ts`). */
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { scoringServices } from '@shared/scoring'
import { announce } from '@/components/announce'
import { useSync } from '@/features/settings/useSync'
import { shadeExample } from '@/model/chat/shades/example'
import { replyShades } from '@/model/chat/shades/ReplyShades'
import { useModel } from '@/model/observable'
import { labsWords, shadeFades, useLabs } from '@/model/settings/labs'
import { scoringKeys } from '@/model/settings/scoringKeys'
import { syncedWords } from '@/model/settings/syncedList'
import { shadeWords } from '../chat/shade'
import { Text as Markdown } from '../chat/Words'
import { confirm } from '../kit/dialogs'
import { Group, LinkRow, Note, Picker, Row, Toggle } from '../kit/rows'
import { SecretRow } from '../kit/typed'

const example = shadeWords([shadeExample.text], shadeExample)![0]!

export function ReplyShading() {
  const labs = useLabs()
  const service = labs.shadesService
  const { label, keysAt } = scoringServices.find(({ value }) => value === service)!
  const keys = useModel(scoringKeys)
  const { problem } = useModel(replyShades)
  const [typed, setTyped] = useState('')
  const isOn = labs.shades !== null
  const isSynced = useSync('shades')?.isSynced === true
  const hasKey = keys.saved?.[service] === true
  useEffect(() => {
    if (isOn) scoringKeys.load()
  }, [isOn])
  // Said once: why a key didn't work as it was tried, or why it stopped working since.
  const wrong = keys.problem ?? (hasKey ? problem : null)
  const canSave = typed.trim() !== '' && !keys.isTrying
  const save = async () => {
    if (!canSave || !(await scoringKeys.save(service, typed))) return
    setTyped('')
    announce('Key saved. It works.')
  }
  const remove = async () => {
    if (isSynced && !(await confirm({ title: syncedWords.removeKey, message: syncedWords.removeKeyNote, action: 'Remove', destructive: true }))) return
    await scoringKeys.remove(service)
  }
  const test = async () => (await scoringKeys.test(service)) && announce('The key works')
  return (
    <>
      <Group>
        <Toggle label={labsWords.shadeReplies} sync="shades" detail={labsWords.shadeRepliesNote(label)} isOn={isOn} onChange={(on) => labs.setShades(on)} />
        {isOn && (
          <View style={styles.example} accessible accessibilityLabel={`Example reply: ${shadeExample.text}`}>
            <Markdown text={shadeExample.text} shaded={{ ...example, fade: labs.shadeFade }} />
          </View>
        )}
        {isOn && <Picker label={labsWords.shadeFade} value={labs.shadeFade} options={[...shadeFades]} onChange={(fade) => labs.setShadeFade(fade)} />}
      </Group>
      {isOn && (
        <Group>
          <Picker
            label="Service"
            value={service}
            options={scoringServices.map(({ value, label }) => ({ value, label }))}
            // What's being said would be about the other one.
            disabled={keys.isTrying}
            onChange={(value) => {
              setTyped('')
              scoringKeys.forget()
              labs.setShadesService(value)
            }}
          />
          {hasKey && <Row label="API key" value={keys.works === service && !wrong ? 'Working' : 'Saved'} />}
          {hasKey && <Row label={keys.isTrying ? 'Testing…' : 'Test Key'} tone="accent" isBusy={keys.isTrying} disabled={keys.isTrying} onPress={() => void test()} />}
          {hasKey && <Row label="Remove Key" tone="danger" disabled={keys.isTrying} onPress={() => void remove()} />}
          {keys.saved && !hasKey && <SecretRow label={`Paste your ${label} key`} value={typed} onChangeText={setTyped} onSubmitEditing={() => void save()} returnKeyType="done" />}
          {keys.saved && !hasKey && <Row label={keys.isTrying ? 'Testing…' : 'Save'} tone="accent" isBusy={keys.isTrying} disabled={!canSave} onPress={() => void save()} />}
          {wrong && <Note tone="danger">{wrong}</Note>}
          {keys.saved && !hasKey && <LinkRow label="Get a key" href={keysAt} />}
        </Group>
      )}
    </>
  )
}

const styles = StyleSheet.create({ example: { paddingHorizontal: 16, paddingVertical: 13 } })
