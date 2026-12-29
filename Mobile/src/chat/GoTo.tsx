/** Go To: the days of a long chat, and your messages in them. A tap shows that place. */
import type { ChatFinder } from '@/features/thread/chatFinder'
import { outlineMarks, outlineSections } from '@/model/chat/chatOutline'
import { openSheet } from '../kit/pages'
import { Group, Note, PageScroll, Row } from '../kit/rows'

/** `leave`: gets to the conversation from here, when more than this sheet is over it. */
export function openGoTo(finder: ChatFinder, leave?: () => void) {
  openSheet({ title: 'Go To', name: 'go_to', render: (close) => <GoTo finder={finder} close={leave ?? close} /> })
}

export function GoTo({ finder, close }: { finder: ChatFinder; close: () => void }) {
  const days = outlineSections(outlineMarks(finder.items()))
  const go = (item: number) => {
    close()
    finder.go(item)
  }
  return (
    <PageScroll>
      {(!finder.hasAll() || days.length === 0) && (
        <Group>
          {!finder.hasAll() && <Note>Earlier days aren’t listed: only recent messages are loaded here.</Note>}
          {days.length === 0 && <Note>Nothing to go to yet.</Note>}
        </Group>
      )}
      {days.map(({ day, yours }) => (
        <Group key={day?.item ?? 'undated'} title={day?.title ?? 'Your messages'}>
          {day && <Row label="Start of the day" symbol="calendar" onPress={() => go(day.item)} />}
          {yours.map(({ item, title }) => (
            <Row key={item} label={title} speech={`Your message: ${title}`} onPress={() => go(item)} />
          ))}
        </Group>
      ))}
    </PageScroll>
  )
}
