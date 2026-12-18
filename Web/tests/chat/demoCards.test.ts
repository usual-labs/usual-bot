/** HelperTests.swift's, ComputerAskTests.swift's and AllowedTests.swift's demo cases: the chat cards show in the demo. */
import { describe, expect, it } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { errandsAsk } from '@/demo/chatCards'
import { gatewayAllowLists } from '@/model/chat/alwaysAllowList'
import { failureAction } from '@/model/chat/turnFailure'

function demo(id: 'demo-work' | 'demo-home') {
  const model = makeDemoGateway({ id, name: id, address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  model.start()
  return model
}

describe('the demo’s chat cards', () => {
  it('has two helpers running and one finished, with Stop and Steer', () => {
    const ops = demo('demo-work').thread('ops')
    expect(ops.state.live.helpers.map((helper) => helper.status)).toEqual(['running', 'running', 'done'])
    expect(ops.controlsHelpers).toBe(true)
    expect(ops.canControl(ops.state.live.helpers[0])).toBe(true)
    ops.stopHelper(ops.state.live.helpers[0].id)
    expect(ops.state.live.helpers.map((helper) => helper.status)).toEqual(['stopped', 'running', 'done'])
  })

  it('shows Forge’s answers in one line, its rules, and Ops’s allowed command', () => {
    const model = demo('demo-work')
    const forge = model.thread('forge')
    const line = forge.state.items.findLast((item) => item.content.kind === 'approvals')
    expect(line?.content).toMatchObject({ kind: 'approvals', answers: [{ choice: 'once' }, { choice: 'session' }, { choice: 'deny' }] })
    expect(forge.approvals.at(-1)).toMatchObject({ kind: 'folder', readWrite: true })
    const contact = model.contacts.find((each) => each.id === 'forge')!
    expect(gatewayAllowLists(model).list(contact).rules).toHaveLength(3)
    expect(model.thread('ops').allowedInChat).toEqual(['ssh db-1 du -sh /var/*'])
    expect(Object.keys(forge.state.replyTimes)).toHaveLength(2)
    expect(model.thread('ops').state.replyClock?.began).toBeLessThan(Date.now() - 80_000)
  })

  it('ends a Home turn without a whole reply one way each, and Errands asks for its computer', () => {
    const model = demo('demo-home')
    const actions = ['default', 'pantry', 'garden', 'travel', 'post', 'music'].map((id) => failureAction(model.thread(id).state.failure!)?.kind)
    expect(actions).toEqual(['tryAgain', 'signInAgain', 'carryOn', 'openBilling', 'switchModel', 'tryAgainAt'])
    const errands = model.thread('errands')
    expect(errands.computerAsk).toBeNull()
    errands.setComputerReady(true)
    expect(errands.computerAsk?.why).toBe(errandsAsk)
    expect(errands.activity).toBe('needsYou')
    errands.skipComputerAsk()
    expect(errands.computerAsk).toBeNull()
  })
})
