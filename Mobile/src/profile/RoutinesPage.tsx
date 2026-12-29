/** The Bot's routines: each one's schedule, switch and last result, and New Routine. */
import { StyleSheet, Text } from 'react-native'
import { errorLine, scheduleLine, separator } from '@/features/routines/routineWords'
import { useRoutineRefresh } from '@/features/routines/useRoutineRefresh'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { type Routine, routineTitle } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import type { TemplateRoutine } from '@/model/routines/template'
import { watch } from '@/model/watch/watch'
import { SwitchRow, unloaded } from '../kit/more'
import { BarButton, openSheet, useBar, usePages } from '../kit/pages'
import { Group, Note, PageScroll } from '../kit/rows'
import { useTheme } from '../theme'
import { NewRoutine } from './NewRoutine'
import { RoutineDetail } from './RoutineDetail'
import { isOnline, useBot, useNow } from './useBot'

export function RoutinesPage({ gateway, id, list: shared }: { gateway: GatewayModel; id: string; list: RoutineList }) {
  const list = useModel(shared)
  const name = useBot(gateway, id)?.name ?? 'the Bot'
  const pages = usePages()
  const now = useNow(30_000)
  useRoutineRefresh([shared], isOnline(gateway))
  const open = (routine: Routine, created?: TemplateRoutine) =>
    pages.push({ title: 'Routine', name: 'routine', render: (close) => <RoutineDetail list={list} id={routine.id} agentName={name} created={created} close={close} /> })
  const add = () =>
    openSheet({
      title: 'New Routine',
      name: 'new_routine',
      render: (close) => (
        <NewRoutine
          list={list}
          agentName={name}
          done={(made) => {
            close()
            if (made) open(made.routine, made)
          }}
        />
      )
    })
  useBar({ headerRight: () => <BarButton symbol="plus" label="New Routine" disabled={list.phase !== 'ready'} onPress={add} /> })
  return (
    <PageScroll>
      <Group title="Scheduled" footer={`You can also ask ${name} in chat, like “every Monday at 9, check our dependencies”.`}>
        {unloaded(list, 'Loading routines…', () => list.refresh())}
        {list.phase === 'ready' && list.routines.length === 0 && <Note>{`No routines yet. A routine has ${name} do something on a schedule, like every weekday at 9.`}</Note>}
        {list.phase === 'ready' &&
          list.routines.map((routine) => (
            <SwitchRow
              key={routine.id}
              label={routineTitle(routine, list.profile)}
              detail={<Status routine={routine} isRunning={list.isRunning(routine)} now={now} />}
              isOn={routine.isOn}
              disabled={routine.isFinished}
              onChange={(isOn) => {
                watch('routine.switched', { on: isOn })
                list.setOn(isOn, routine)
              }}
              onPress={() => open(routine)}
              hint="Shows the routine, its past runs and what you can change"
            />
          ))}
        {list.problem && <Note tone="danger">{list.problem}</Note>}
      </Group>
    </PageScroll>
  )
}

/** "Weekdays at 8:00 AM · next tomorrow", that it runs now or how the last run went wrong, and why under it. */
function Status({ routine, isRunning, now }: { routine: Routine; isRunning: boolean; now: number }) {
  const theme = useTheme()
  const { words, running, wentWrong } = scheduleLine(routine, isRunning, now)
  const reason = isRunning ? null : errorLine(routine)
  return (
    <>
      <Text style={[styles.status, { color: theme.secondary }]}>
        {words}
        {(running ?? wentWrong) && words && separator}
        {running && <Text style={{ color: theme.ink }}>{running}</Text>}
        {wentWrong && <Text style={{ color: theme.danger }}>{wentWrong}</Text>}
      </Text>
      {reason && (
        <Text style={[styles.status, { color: theme.danger }]} numberOfLines={3}>
          {reason}
        </Text>
      )}
    </>
  )
}

const styles = StyleSheet.create({ status: { fontSize: 14, lineHeight: 19 } })
