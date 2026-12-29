/** What a Bot left running, as the line under its name, the chat list and its profile say it, and Stop. */
import { afterEach, describe, expect, it } from 'vitest'
import { parseProcesses, processRunTime, processTail, sameProcesses } from '@/model/chat/backgroundProcess'
import { ThreadState } from '@/model/chat/threadState'
import type { ChatThread } from '@/model/chat/ChatThread'
import { backgroundWork, lastLine, processName, runningWork } from '@/model/chat/runningWork'
import { previewText } from '@/features/sidebar/speech'
import type { Contact } from '@/model/contact'
import { workingLine } from '@/model/gateway/sidebar'
import { type ScriptedGateway, until } from './gateway'
import { openChat } from './play'

const gateways: ScriptedGateway[] = []
afterEach(() => gateways.splice(0).forEach((gateway) => gateway.stop()))

const idle = { session_id: 'local-chat', running: false, display_messages: [], pending: [] }

describe('background commands', () => {
  it('keeps only the running ones, with when they started and their latest output', () => {
    const now = 1_000_000_000
    const rows = [
      { session_id: 'p1', command: 'gh pr checks 214 --watch', status: 'running', started_epoch: 999_000, output_tail: 'pending' },
      { session_id: 'p2', command: 'make', status: 'exited' },
      { session_id: 'p3', command: 'tail -f log', status: 'running', uptime_seconds: 120, output_preview: 'x'.repeat(2500) },
      { command: 'no id', status: 'running' }
    ]
    const processes = parseProcesses(rows, [], now)
    expect(processes.map((process) => process.id)).toEqual(['p1', 'p3'])
    expect(processes[0].startedAt).toBe(999_000_000)
    expect(processes[1].startedAt).toBe(now - 120_000)
    expect(processes[1].output.length).toBe(2000)
    // A start already known stays, rather than drifting with each read's uptime.
    const later = parseProcesses([{ ...rows[2], uptime_seconds: 150 }], processes, now + 60_000)
    expect(later[0].startedAt).toBe(now - 120_000)
    expect(sameProcesses(parseProcesses(rows, [], now), processes)).toBe(true)
  })

  it('calls a command by the script it runs, or by its first line', () => {
    const named = (command: string) => processName({ command })
    expect(named('cd ~/code/site && nohup bash scripts/deploy-check.sh --wait > /tmp/check.log 2>&1')).toBe('deploy-check.sh')
    expect(named('./watch-boiler.sh --until-temp 21')).toBe('watch-boiler.sh')
    expect(named('for i in 1 2; do\n  sh "/tmp/job a/job-a.sh"\ndone')).toBe('job-a.sh')
    expect(named('cd "/my folder" && gh pr checks 214 --watch\n--interval 30')).toBe('gh pr checks 214 --watch')
    expect(named('  ')).toBe('A command')
    expect(lastLine({ output: 'one\ntwo\n\n' })).toBe('two')
    expect(lastLine({ output: '' })).toBeNull()
  })

  it('counts helpers a reply left behind, but not those of a reply still running', () => {
    const state = new ThreadState()
    state.live.adoptHelpers([{ subagent_id: 'a', goal: 'Read', status: 'running', started_at: 60 }], 0)
    const thread = { state, runningProcesses: [{ id: 'p', command: 'make', startedAt: 90_000, output: '' }] } as unknown as ChatThread
    expect(backgroundWork(thread)).toMatchObject({ since: 60_000, helpers: [{ id: 'a' }], processes: [{ id: 'p' }] })
    state.isRunning = true
    expect(backgroundWork(thread)).toMatchObject({ since: 90_000, helpers: [] })
    // The profile lists them all.
    expect(runningWork(thread)).toMatchObject({ since: 60_000, helpers: [{ id: 'a' }] })
    expect(runningWork({ state: new ThreadState(), runningProcesses: [] } as unknown as ChatThread)).toBeNull()
  })

  it('shows the last lines printed, and how long it has run', () => {
    expect(processTail('')).toBeNull()
    expect(processTail('\n  \n')).toBeNull()
    expect(processTail(['1', '2', '3', '4', '5', '6', '7', '', ''].join('\n'))).toBe('2\n3\n4\n5\n6\n7')
    expect(processTail('a\n\nb')).toBe('a\n\nb')
    expect(processRunTime(30)).toBe('just started')
    expect(processRunTime(4 * 60 + 10)).toBe('4 min')
    expect(processRunTime(3600)).toBe('1 hr')
    expect(processRunTime(72 * 60)).toBe('1 hr, 12 min')
  })

  it('stops a command through the gateway, and says when it couldn’t', async () => {
    const opened = await openChat(idle, (gateway) => (gateway.processes = [{ session_id: 'p1', command: 'sleep 600', status: 'running', uptime_seconds: 5 }]))
    gateways.push(opened.gateway)
    const { thread, gateway } = opened
    await until(() => thread.runningProcesses.length === 1, 'the command to show')

    thread.stopProcess('p1')
    expect(thread.stoppingProcesses.has('p1')).toBe(true)
    // Asked twice, it goes once.
    thread.stopProcess('p1')
    const params = await gateway.answer(1, 'process.kill', {}, { code: 5000, message: 'no such process' })
    expect(params).toEqual({ session_id: 'local-chat', process_id: 'p1', profile: 'scout' })
    await until(() => thread.stoppingProcesses.size === 0, 'Stop to finish')
    expect(gateway.sent.filter((frame) => frame.method === 'process.kill')).toHaveLength(1)
    const notices = thread.state.items.flatMap((item) => (item.content.kind === 'notice' ? [item.content.text] : []))
    // Never the command.
    expect(notices.some((notice) => notice.startsWith('Couldn’t stop the background task: '))).toBe(true)
  })
})

describe('a Bot’s row while commands run', () => {
  const bot = (backgroundWork?: string): Contact => ({ id: 'forge', name: 'Forge', kind: 'agent', memberIds: [], unreadCount: 0, activity: 'working', isPinned: false, preview: 'Done.', backgroundWork })

  it('only says that something runs, once the reply is over', () => {
    const running = parseProcesses([{ session_id: 'p1', command: 'gh pr checks 214', status: 'running' }], [])
    expect(workingLine(0, running, false)).toBe('Running in background')
    expect(workingLine(1, [], false)).toBe('Running in background')
    expect(workingLine(1, running, true)).toBeNull()
    expect(workingLine(0, [], false)).toBeNull()
    expect(previewText(bot('Running in background'))).toBe('Running in background')
    expect(previewText(bot())).toBe('Done.')
  })
})
