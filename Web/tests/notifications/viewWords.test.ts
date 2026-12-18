// @vitest-environment jsdom
/**
 * AgentAlert.swift's and RoomThread.swift's request alerts follow the view: the command in the
 * Advanced view, only what kind of request in the Simple one, as Waiting on you does.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { chatPreferences } from '@/features/settings/chatPreferences'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { ChatThread } from '@/model/chat/ChatThread'
import type { ApprovalPrompt } from '@/model/chat/prompts'
import { waitingRequests } from '@/model/rooms/roomStatus'

afterEach(() => window.localStorage.clear())

const command: ApprovalPrompt = { id: 'p1', sessionId: 's1', command: 'rm -rf build', description: 'recursive delete', choices: ['once', 'deny'], kind: 'command' }
const folder: ApprovalPrompt = { id: 'p2', sessionId: 's1', command: '/Users/me/Projects', description: 'Reads your projects', choices: ['once', 'deny'], kind: 'folder' }

function asked(approvals: ApprovalPrompt[]): string[] {
  const alerts: AgentAlert[] = []
  const thread = new ChatThread(
    {
      gatewayId: 'gw',
      isDemo: false,
      link: () => null,
      profile: () => 'forge',
      wasRead: () => undefined,
      openEnded: () => undefined,
      earlyEvents: () => [],
      sidebarChanged: () => undefined,
      alert: (alert) => alerts.push(alert),
      alertWithdrawn: () => undefined,
      chatOpened: () => undefined
    },
    'forge'
  )
  thread.approvals = approvals
  thread.announceRequests()
  return alerts.map((alert) => alert.preview ?? '')
}

const roomAsks = (approvals: ApprovalPrompt[]) =>
  waitingRequests(
    approvals.map((prompt) => ({ id: prompt.id, memberId: 'm-forge', prompt }) as never),
    [],
    new Set(),
    () => null,
    () => 'Forge'
  ).map((request) => request.text)

describe('an approval’s alert', () => {
  it('names the command in the Advanced view', () => {
    chatPreferences.set('advancedView', true)
    expect(asked([command])).toEqual(['Wants to run “rm -rf build”'])
    expect(roomAsks([command])).toEqual(['Forge wants to run “rm -rf build”'])
  })

  it('says only what kind of request in the Simple view', () => {
    expect(asked([command, folder])).toEqual(['Wants to run a command', 'Wants to open a folder'])
    expect(roomAsks([command, folder])).toEqual(['Forge wants to run a command', 'Forge wants to open a folder'])
  })
})
