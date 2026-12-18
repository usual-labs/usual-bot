/**
 * Port of HermesKit/Setup/ModelSetup+Demo.swift: the demo's Models and keys, kept in memory. Nous
 * Portal on its free trial and the default, an Anthropic key saved, OpenRouter waiting for one, and
 * the free model offered. A key that doesn't start with `sk-` fails the check. Its pages aren't
 * opened: they're made up.
 */
import type { ModelProvider } from '@/model/usage/planLimit'
import type { ModelAccount, ModelKey, ModelSetup } from '@/model/setup/modelSetup'

const demoModels: Record<string, string[]> = {
  nous: ['Hermes-4-405B', 'Hermes-4-70B'],
  'openai-codex': ['gpt-5.5-codex', 'gpt-5.5'],
  'xai-oauth': ['grok-5'],
  openrouter: ['x-ai/grok-5', 'deepseek/deepseek-v4', 'anthropic/claude-sonnet-5-5'],
  openai: ['gpt-5.5', 'gpt-5.5-mini'],
  gemini: ['gemini-3-pro']
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function addProvider(setup: ModelSetup, slug: string, name: string) {
  const models = demoModels[slug]
  if (models && !setup.providers.some((provider) => provider.slug === slug)) setup.providers = [...setup.providers, { slug, name, models, limits: [] }]
}

export async function demoSignIn(setup: ModelSetup, account: ModelAccount) {
  setup.signIns.set(account.id, { kind: 'code', code: 'HRMS-4821', page: 'https://hermes.example.com/device' })
  setup.update()
  // The provider's page takes a moment, so the code shows.
  await pause(3_000)
  if (!setup.signIns.has(account.id)) return
  setup.signIns.delete(account.id)
  setup.accounts = setup.accounts?.map((row) => (row.id === account.id ? { ...row, isSignedIn: true, isFreeTrial: false } : row)) ?? null
  // Hermes offers the free model only to the trial's guest, which a sign-in replaces.
  if (account.isFreeTrial) setup.freeModel = null
  addProvider(setup, account.id, account.name)
  setup.notice = `Signed in to ${account.name}.`
  setup.update()
}

export function demoSignOut(setup: ModelSetup, account: ModelAccount) {
  setup.accounts = setup.accounts?.map((row) => (row.id === account.id ? { ...row, isSignedIn: false, isFreeTrial: false } : row)) ?? null
  setup.providers = setup.providers.filter((provider) => provider.slug !== account.id)
  setup.notice = `Signed out of ${account.name}.`
  if (setup.current?.provider === account.id) setup.notWorking = `No credentials found for ${account.name}. Sign in again.`
  setup.update()
}

export async function demoSaveKey(setup: ModelSetup, value: string, key: ModelKey): Promise<boolean> {
  // The provider takes a moment to answer, so Checking shows.
  await pause(1_000)
  if (!value.startsWith('sk-')) {
    setup.problem = 'That API key was rejected. Double-check it and try again.'
    return false
  }
  setup.keys = setup.keys?.map((row) => (row.name === key.name ? { ...row, isSet: true } : row)) ?? null
  addProvider(setup, key.provider, key.providerName)
  setup.notice = `Saved the ${key.providerName} key.`
  return true
}

export function demoRemoveKey(setup: ModelSetup, key: ModelKey) {
  setup.keys = setup.keys?.map((row) => (row.name === key.name ? { ...row, isSet: false } : row)) ?? null
  setup.providers = setup.providers.filter((provider) => provider.slug !== key.provider)
  setup.notice = `Removed the ${key.providerName} key.`
  setup.update()
}

/** The demo's setup. `providers` are the demo's catalogue (Anthropic first), after Nous. `?demo-no-model` shows Hermes unable to reply, as "I'm new" meets it. */
export function showModelSetupDemo(setup: ModelSetup, providers: ModelProvider[], noModel = false) {
  setup.isDemo = true
  setup.current = { provider: 'nous', providerName: 'Nous Portal', model: 'Hermes-4-405B' }
  setup.providers = [{ slug: 'nous', name: 'Nous Portal', models: demoModels.nous, limits: [] }, ...providers.slice(0, 1)]
  setup.accounts = [
    // On the free trial, as the free model it offers needs.
    { id: 'nous', name: 'Nous Portal', flow: 'deviceCode', isSignedIn: false, canSignOut: true, command: null, isFreeTrial: true },
    { id: 'openai-codex', name: 'ChatGPT or Codex Subscription', flow: 'deviceCode', isSignedIn: false, canSignOut: true, command: null, isFreeTrial: false },
    { id: 'xai-oauth', name: 'xAI Grok (SuperGrok or Premium+)', flow: 'deviceCode', isSignedIn: false, canSignOut: true, command: null, isFreeTrial: false },
    { id: 'anthropic', name: 'Anthropic Account', flow: 'elsewhere', isSignedIn: false, canSignOut: false, command: 'hermes auth add anthropic', isFreeTrial: false }
  ]
  setup.keys = [
    { name: 'ANTHROPIC_API_KEY', provider: 'anthropic', providerName: 'Anthropic', isSet: true, page: 'https://console.anthropic.com/settings/keys' },
    { name: 'GEMINI_API_KEY', provider: 'gemini', providerName: 'Google Gemini', isSet: false, page: 'https://aistudio.google.com/app/apikey' },
    { name: 'OPENAI_API_KEY', provider: 'openai', providerName: 'OpenAI', isSet: false, page: 'https://platform.openai.com/api-keys' },
    { name: 'OPENROUTER_API_KEY', provider: 'openrouter', providerName: 'OpenRouter', isSet: false, page: 'https://openrouter.ai/keys' }
  ]
  setup.checksKeys = true
  setup.endpoints = [{ id: 'studio', name: 'Studio', address: 'http://100.101.102.103:1234/v1', model: 'qwen3-32b', isInUse: false }]
  setup.notWorking = noModel ? 'No credentials found for Nous Portal. Sign in again.' : null
  // The free model: offered, not in use until Use Free Model.
  setup.freeModel = { model: 'nous/welcome', label: 'Nous · free tier', check: null }
  setup.freeRoute = false
  setup.phase = { kind: 'ready' }
  setup.update()
}
