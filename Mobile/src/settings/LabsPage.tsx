/** Settings › Labs: what's being tried out. */
import { labsWords, statusPlaces, useLabs } from '@/model/settings/labs'
import { Group, PageScroll, Picker, Toggle } from '../kit/rows'

export function LabsPage() {
  const labs = useLabs()
  return (
    <PageScroll>
      <Group title={labsWords.section}>
        <Picker label={labsWords.statusPlace} detail={labsWords.statusPlaceNote} value={labs.statusPlace} options={[...statusPlaces]} onChange={(place) => labs.setStatusPlace(place)} />
      </Group>
      <Group title={labsWords.screenSection} footer={labsWords.footer}>
        <Toggle label={labsWords.liveScreen} detail={labsWords.liveScreenNote} isOn={labs.liveScreen} onChange={(on) => labs.setLiveScreen(on)} />
      </Group>
    </PageScroll>
  )
}
