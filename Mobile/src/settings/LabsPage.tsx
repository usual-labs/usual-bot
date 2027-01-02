/** Settings › Labs: what's being tried out, in one list. The routines calendar is only on the Mac. */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useModel } from '@/model/observable'
import { labsWords, statusPlaces, useLabs } from '@/model/settings/labs'
import { TryAgain } from '../kit/more'
import { Group, PageScroll, Picker, Toggle } from '../kit/rows'
import { tinyEars } from '../phone/tinyEars'
import { ReplyShading } from './ReplyShading'

export function LabsPage() {
  const labs = useLabs()
  useModel(tinyEars)
  const chats = useChatPreferences()
  return (
    <PageScroll>
      <Group title={labsWords.heading}>
        <Picker label={labsWords.statusPlace} sync="statusPlace" value={labs.statusPlace} options={[...statusPlaces]} onChange={(place) => labs.setStatusPlace(place)} />
        <Toggle label={labsWords.replyBubbles} sync="replyBubbles" isOn={labs.replyBubbles} onChange={(on) => labs.setReplyBubbles(on)} />
        <Toggle label={labsWords.clearBox} sync="clearBox" detail={labsWords.clearBoxNote} isOn={labs.clearBox} onChange={(on) => labs.setClearBox(on)} />
        <Toggle label={labsWords.liveScreen} detail={labsWords.liveScreenNote} isOn={labs.liveScreen} onChange={(on) => labs.setLiveScreen(on)} />
        <Toggle label={labsWords.artifactWakes} detail={labsWords.artifactWakesNote} isOn={labs.artifactWakes} onChange={(on) => labs.setArtifactWakes(on)} />
        <Toggle label={labsWords.xPosts} sync="xPosts" detail={labsWords.xPostsNote('iPhone')} isOn={chats.showsXPosts} onChange={(on) => chats.set('showsXPosts', on)} />
        {tinyEars.isHere && <Toggle label={labsWords.tinyDictation} detail={tinyDetail()} isOn={labs.tinyDictation} disabled={tinyEars.mine === null} onChange={(on) => tinyEars.turn(on)} />}
        {tinyEars.problem !== null && <TryAgain run={() => tinyEars.fetch()} />}
      </Group>
      <ReplyShading />
    </PageScroll>
  )
}

/** What TinyASR would take, how far along it is, or that it's what hears you. */
function tinyDetail(): string {
  if (tinyEars.mine === null) return 'It doesn’t know this iPhone’s language.'
  if (tinyEars.share !== null) return `Downloading, ${Math.floor(tinyEars.share * 100)}%`
  return tinyEars.problem ?? (tinyEars.isReady ? 'What you say stays on this iPhone.' : labsWords.tinyDictationNote(Math.round(tinyEars.bytes / 1_000_000)))
}
