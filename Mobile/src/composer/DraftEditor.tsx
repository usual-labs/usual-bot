/** The larger editor for a long draft: the box's own words, so closing it leaves them there. */
import { View } from 'react-native'
import { useModel } from '@/model/observable'
import { BarButton, openSheet, useBar } from '../kit/pages'
import type { BoxText } from './boxText'
import { WritingPage } from './PasteSheet'

/** The box's lines from which it's offered. */
export const longDraftLines = 5

export interface DraftSending {
  send: () => void
  /** While a reply runs. */
  queue: (() => void) | null
}

export function openDraftEditor(words: BoxText, sending: () => DraftSending) {
  openSheet({ title: 'Message', name: 'draft_editor', render: (close) => <DraftEditor words={words} sending={sending} close={close} /> })
}

function DraftEditor({ words, sending, close }: { words: BoxText; sending: () => DraftSending; close: () => void }) {
  useModel(words.model)
  const isEmpty = words.read().trim() === ''
  const { queue } = sending()
  const go = (run: () => void) => {
    close()
    run()
  }
  useBar({
    headerRight: () => (
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {queue && <BarButton symbol="text.append" label="Queue" disabled={isEmpty} onPress={() => go(queue)} />}
        <BarButton symbol="arrow.up" label="Send" prominent disabled={isEmpty} onPress={() => go(() => sending().send())} />
      </View>
    )
  })
  return <WritingPage text={words.read()} onChange={words.write} label="Message" isFocused size={18} />
}
