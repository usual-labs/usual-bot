/** The alarms and timers a Bot set on this iPhone, to see and to take back: iOS shows an app's alarms nowhere else until they ring. */
import { useEffect, useState } from 'react'
import { timeOf } from '@/features/thread/dateLabels'
import { useModel } from '@/model/observable'
import { safeWords, watch } from '@/model/watch/watch'
import { native, type PhoneAlarm } from '../../modules/phone-data'
import { RowButton } from '../kit/more'
import { Group, Row } from '../kit/rows'
import { conjunction } from '../kit/words'
import { phoneAccess } from '../phone/access'
import { page } from '../phone/page'

/** When one rings: "7:30 AM", "Fri, Jan 2, 7:30 AM", or "7:30 AM on Monday and Friday". */
export function alarmTime({ rings_at, time, weekdays }: PhoneAlarm, now = new Date()): string {
  if (rings_at) {
    const at = new Date(rings_at)
    if (at.toDateString() === now.toDateString()) return timeOf(at)
    return `${at.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${timeOf(at)}`
  }
  if (!time) return ''
  const [hour = 0, minute = 0] = time.split(':').map(Number)
  const at = timeOf(new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute))
  if (!weekdays?.length) return at
  return weekdays.length === 7 ? `${at} every day` : `${at} on ${conjunction(weekdays.map((day) => day[0]!.toUpperCase() + day.slice(1)))}`
}

export function PhoneAlarms({ profile }: { profile: string }) {
  // It says so when a Bot set one.
  const access = useModel(phoneAccess)
  const [alarms, setAlarms] = useState<PhoneAlarm[]>([])
  const [again, setAgain] = useState(0)
  useEffect(() => page.onVisibility(() => setAgain((times) => times + 1)), [])
  const { alarmsSet } = access
  useEffect(() => {
    let left = false
    native?.alarms(profile).then(
      (all) => !left && setAlarms(JSON.parse(all) as PhoneAlarm[]),
      (error: unknown) => watch('problem.phone_alarms', { words: safeWords(error) })
    )
    return () => {
      left = true
    }
  }, [profile, again, alarmsSet])
  if (alarms.length === 0) return null
  const cancel = async (alarm: PhoneAlarm) => {
    watch('phone.alarm_cancelled', { kind: alarm.kind, gone: !(await native!.cancelAlarm(alarm.id, profile)) })
    setAgain((times) => times + 1)
  }
  return (
    <Group title="Set on This iPhone">
      {alarms.map((alarm) => (
        <Row key={alarm.id} label={alarm.label} symbol={alarm.kind === 'timer' ? 'timer' : 'alarm'} detail={alarmTime(alarm)} trailing={<RowButton title="Cancel" label={`Cancel ${alarm.label}`} onPress={() => void cancel(alarm)} />} />
      ))}
    </Group>
  )
}
