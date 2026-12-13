// @vitest-environment jsdom
/** Port of HermesKitTests/GatewaySetupTests.swift, ProblemReportTests.swift and ErrorCodeTests.swift, for the web's codes. */
import { describe, expect, it } from 'vitest'
import type { GatewaySummary } from '@shared/api'
import { ApiFailure } from '@/api'
import type { AppModel } from '@/model/AppModel'
import { connectionCode, signInCode } from '@/model/report/errorCode'
import { demoTrace, type ProblemReport, reportEvents, reportIssue, reportText } from '@/model/report/problemReport'
import { addressKind, traceLine } from '@/model/report/reportRedaction'
import { cleanSetupName, GatewaySetups, readSetupCode, setupChoice, setupLink, setupHost, SetupProblem } from '@/model/setup/gatewaySetup'

describe('setup codes', () => {
  it('reads back its address and name', () => {
    const setup = readSetupCode(setupLink({ address: 'https://hermes.example.com', name: 'Work Mac' }))
    expect(setup).toEqual({ address: 'https://hermes.example.com', name: 'Work Mac' })
    expect(setupLink(setup)).toBe('usualbot://setup?address=https%3A%2F%2Fhermes.example.com&name=Work%20Mac')
  })

  it('holds nothing but the address and name, and ignores the rest', () => {
    expect(setupLink({ address: 'http://100.101.102.103:9119', name: null })).toBe('usualbot://setup?address=http%3A%2F%2F100.101.102.103%3A9119')
    const padded = readSetupCode('usualbot://setup?address=https%3A%2F%2Fhermes.example.com&token=abc&name=%20Home%20')
    expect(padded).toEqual({ address: 'https://hermes.example.com', name: 'Home' })
  })

  it('uses only a well-formed http address', () => {
    expect(() => readSetupCode('https://hermes.example.com')).toThrow(SetupProblem)
    expect(() => readSetupCode('usualbot://setup')).toThrow('That isn’t a Usual Bot setup code.')
    for (const address of ['hermes.example.com', 'ftp%3A%2F%2Fhermes.example.com', 'https%3A%2F%2Fme%3Asecret%40hermes.example.com']) {
      expect(() => readSetupCode(`usualbot://setup?address=${address}`)).toThrow('That doesn’t look like a gateway address.')
    }
  })

  it('never lets a name pass for an address, and keeps it to one plain line', () => {
    const spoof = readSetupCode('usualbot://setup?address=https%3A%2F%2Fevil.example.net&name=hermes.example.com')
    expect(setupHost(spoof)).toBe('evil.example.net')
    expect(spoof.name).toBeNull()
    expect(cleanSetupName('Wo‮rk\nHome\u0007')).toBe('Wo rk Home')
    expect(cleanSetupName('Mac mini')).toBe('Mac mini')
    expect(cleanSetupName(' ‏\n ')).toBeNull()
    expect(cleanSetupName('a'.repeat(200))).toHaveLength(60)
  })

  it('says what adding would do here', () => {
    const work: GatewaySummary = { id: 'work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }
    const home: GatewaySummary = { id: 'home', name: 'Home', address: 'https://home.example.com', signedIn: true }
    const app = { gateways: [work, home], showsConnect: false, active: { id: 'work' }, returnGatewayId: null } as unknown as AppModel
    expect(setupChoice(app, { address: 'https://hermes.example.com', name: null })).toEqual({ kind: 'inUse' })
    expect(setupChoice(app, { address: 'https://HOME.example.com/', name: null })).toEqual({ kind: 'switchTo', id: 'home' })
    expect(setupChoice(app, { address: 'https://other.example.com', name: null })).toEqual({ kind: 'full' })
    const connecting = { ...app, gateways: [work], showsConnect: true, active: null, returnGatewayId: 'work' } as unknown as AppModel
    expect(setupChoice(connecting, { address: 'https://hermes.example.com', name: null })).toEqual({ kind: 'switchTo', id: 'work' })
    expect(setupChoice(connecting, { address: 'https://other.example.com', name: null })).toEqual({ kind: 'add' })
  })

  it('asks before anything, and a bad code says why and offers nothing', () => {
    const setups = new GatewaySetups({} as AppModel)
    setups.offerScanned('usualbot://setup?address=https%3A%2F%2Fhermes.example.com')
    expect(setups.offer?.address).toBe('https://hermes.example.com')
    setups.offerFirst(['https://example.com/menu', 'usualbot://setup?address=nope'])
    expect(setups.offer).toBeNull()
    expect(setups.problem).toBe('That doesn’t look like a gateway address.')
    setups.offerFirst([])
    expect(setups.problem).toBe('There’s no code in that picture. Try one where the whole code shows.')
    setups.dismiss()
    expect(setups.problem).toBeNull()
  })
})

describe('error codes', () => {
  it('names a drop by the relay’s close', () => {
    expect(connectionCode({ code: 4502, reason: 'gateway unreachable' }, true)).toBe('UB-CONN-UNREACHABLE')
    expect(connectionCode({ code: 4502, reason: 'gateway answered 502' }, true)).toBe('UB-CONN-502')
    expect(connectionCode({ code: 4401, reason: 'gateway answered 403' }, true)).toBe('UB-CONN-403')
    expect(connectionCode({ code: 4401, reason: 'Sign in again.' }, true)).toBe('UB-CONN-SIGNIN')
    expect(connectionCode({ code: 1005, reason: '' }, true)).toBe('UB-CONN-TIMEOUT')
    expect(connectionCode({ code: 1006, reason: '' }, true)).toBe('UB-CONN-CLOSED')
    expect(connectionCode({ code: 4403, reason: 'origin' }, true)).toBe('UB-CONN-REFUSED')
    expect(connectionCode({ code: 4502, reason: 'gateway unreachable' }, false)).toBe('UB-CONN-NETWORK')
  })

  it('names a sign-in that didn’t finish by the server’s answer', () => {
    expect(signInCode(new ApiFailure(400, 'bad_address', 'A gateway on the internet needs https.'))).toBe('UB-SIGNIN-INSECURE')
    expect(signInCode(new ApiFailure(400, 'bad_address', 'Enter the gateway’s address.'))).toBe('UB-SIGNIN-ADDRESS')
    expect(signInCode(new ApiFailure(409, 'too_many', ''))).toBe('UB-SIGNIN-LIMIT')
    expect(signInCode(new ApiFailure(502, 'unreachable', ''))).toBe('UB-SIGNIN-UNREACHABLE')
    expect(signInCode(new ApiFailure(401, 'wrong_password', ''))).toBe('UB-SIGNIN-FAILED')
    expect(signInCode(new ApiFailure(0, 'offline', ''))).toBe('UB-SIGNIN-NETWORK')
    expect(signInCode(new Error('?'))).toBe('UB-SIGNIN-OTHER')
  })
})

describe('problem reports', () => {
  const now = 1_000_000_000

  it('keeps only the app’s own words from the trace', () => {
    const events = reportEvents(demoTrace(now), now)
    expect(events).toContain('-03:25 turn.submit bytes=412')
    expect(events).toContain('-02:00 link.dropped attempt=1')
    expect(events.join('\n')).not.toMatch(/fdee430d|7f3a91|100\.101|Ada/)
    expect(traceLine('hermes.example.com ms=2')).toBeNull()
    expect(traceLine('rpc method=hermes.example.com ms=12')).toBe('rpc ms=12')
    expect(traceLine('link.online version=10.0.0.1')).toBe('link.online')
  })

  it('says only what kind of address the gateway has', () => {
    expect(addressKind('http://100.101.102.103:9119')).toBe('a Tailscale address, over http')
    expect(addressKind('http://192.168.1.20:9119')).toBe('a local network address, over http')
    expect(addressKind('http://127.0.0.1:9119')).toBe('the Usual Bot server’s own machine, over http')
    expect(addressKind('https://hermes.example.com')).toBe('hermes.example.com (a public address, not the real one), over https')
  })

  const report: ProblemReport = {
    app: 'Usual Bot for the web 0.7.0 (1)',
    browser: 'Chrome on Mac, in a tab, wide layout',
    gateway: ['Address: a Tailscale address, over http'],
    connection: 'Offline for under a minute (UB-CONN-502)',
    errorCode: 'UB-CONN-502',
    events: Array.from({ length: 300 }, (_, index) => `-04:00 link.dropped attempt=${index} reason=UB-CONN-502`),
    minutes: 5
  }

  it('writes the user’s words, then every section', () => {
    const text = reportText(report, '  ')
    expect(text.startsWith('## What happened\n(Not written)\n\n## Error\nUB-CONN-502\n\n## App\n')).toBe(true)
    expect(text).toContain('## Last 5 minutes of events\n```\n-04:00 link.dropped attempt=0')
  })

  it('fits a GitHub issue link by leaving out the oldest events, then asks for a paste', () => {
    const issue = reportIssue(report, 'It dropped.')
    expect(issue.carriesReport).toBe(true)
    expect(issue.url.length).toBeLessThanOrEqual(7000)
    expect(issue.url).toContain('title=Problem%20report%3A%20UB-CONN-502')
    expect(decodeURIComponent(issue.url)).toContain('earlier events left out to fit a link.')
    const long = reportIssue(report, 'x'.repeat(8000))
    expect(long.carriesReport).toBe(false)
    expect(decodeURIComponent(long.url)).toContain('paste it here')
  })
})
