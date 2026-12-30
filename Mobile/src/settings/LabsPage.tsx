/** Settings › Labs: what's being tried out. */
import { labsWords, statusPlaces, useLabs } from '@/model/settings/labs'
import { Group, PageScroll, Picker } from '../kit/rows'

export function LabsPage() {
  const labs = useLabs()
  return (
    <PageScroll>
      <Group title={labsWords.section} footer={labsWords.footer}>
        <Picker label={labsWords.statusPlace} detail={labsWords.statusPlaceNote} value={labs.statusPlace} options={[...statusPlaces]} onChange={(place) => labs.setStatusPlace(place)} />
      </Group>
    </PageScroll>
  )
}
