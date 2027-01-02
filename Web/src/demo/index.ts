/**
 * The app as the server's demo mode (`USUALBOT_DEMO=1`) shows it, with two made-up gateways, Work and Home,
 * so the switcher shows. Nothing connects and nothing is saved: the demo's models have no link, and drafts
 * last only as long as the page. Query switches: `?demo-link-down`, `?demo-no-network`,
 * `?demo-plugin-update`, `?demo-plugin=broken` (`DemoPluginState`), `?demo-sandbox`, `?demo-broken-artifact`.
 */
import type { AppInfo, GatewaySummary } from '@shared/api'
import { errorWords } from '@/gateway/errors'
import { AppModel } from '@/model/AppModel'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { showHomeDemo, homeAddress } from '@/demo/home'
import { applyDemoExtensions, type DemoContext } from '@/demo/registry'
import { showWorkDemo, workAddress } from '@/demo/work'
import '@/demo/profile'
import '@/demo/media'
import '@/demo/widgets'
import '@/demo/chats'
import '@/demo/chatCards'
import '@/demo/search'
import '@/demo/vault'
import '@/demo/composer'
import '@/demo/notifications'
import '@/demo/setup'
import '@/demo/bringOver'
import '@/demo/finding'
import '@/demo/sidebar'
import '@/demo/inbox'
import '@/demo/sideChats'
import '@/demo/storage'
import '@/demo/artifacts'
import '@/demo/synced'

export const demoGateways: GatewaySummary[] = [
  { id: 'demo-work', name: 'Work', address: workAddress, signedIn: true },
  { id: 'demo-home', name: 'Home', address: homeAddress, signedIn: true }
]

/** A demo gateway's model, filled with its scene. */
export function makeDemoGateway(summary: GatewaySummary, now = Date.now(), flags = demoFlags()): GatewayModel {
  const model = new GatewayModel({ summary, isDemo: true })
  const context: DemoContext = { scene: summary.id === 'demo-home' ? 'home' : 'work', now, ago: (minutes) => now - minutes * 60_000, flags }
  if (context.scene === 'home') showHomeDemo(model, context)
  else showWorkDemo(model, context)
  // The demo with its link down, to see what a bad network shows without one.
  if (flags.has('demo-link-down') || flags.has('demo-no-network')) {
    const hasNetwork = !flags.has('demo-no-network')
    model.demoLink = {
      applies: true,
      hasNetwork,
      isOnline: false,
      offlineSince: now - 60_000,
      kind: 'offline',
      problem: hasNetwork ? errorWords.timedOut : errorWords.noNetwork
    }
  }
  applyDemoExtensions(model, context)
  return model
}

/** The demo app: Work in use, and Home with notifications waiting, so the switcher's dot shows. */
export function createDemoApp(info: AppInfo, flags = demoFlags()): AppModel {
  const now = Date.now()
  const app = new AppModel(info, { gateways: demoGateways, makeGateway: (summary) => makeDemoGateway(summary, now, flags) })
  app.gatewaysWithNews = new Set(['demo-home'])
  return app
}

function demoFlags(): URLSearchParams {
  return new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)
}
