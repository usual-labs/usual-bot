/** Settings › Labs: what's being tried out, in one list. The routines calendar is only on the Mac. */
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { labsWords, statusPlaces, useLabs } from '@/model/settings/labs'
import { Group, PageScroll, Picker, Toggle } from '../kit/rows'
import { ReplyShading } from './ReplyShading'

export function LabsPage() {
  const labs = useLabs()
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
      </Group>
      <ReplyShading />
    </PageScroll>
  )
}
