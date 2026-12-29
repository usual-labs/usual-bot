/**
 * Settings › Connect Apps: the plugins on the gateway, what each Bot may use on this iPhone, and how a
 * Bot's browser shows here.
 */
import { useState } from 'react'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useActiveGateway } from '@/model/react'
import { type BrowserPicture, saveBrowserPicture, savedBrowserPicture } from '@/model/screen/botBrowser'
import { watch } from '@/model/watch/watch'
import { BotAvatar } from '../kit/Avatar'
import { confirm } from '../kit/dialogs'
import { type Page, usePages } from '../kit/pages'
import { Group, Note, PageScroll, Picker, Row } from '../kit/rows'
import { phoneAccess } from '../phone/access'
import { PhonePage, phoneSummary } from '../profile/PhonePage'
import { PluginsPage } from './PluginsPage'

export const appsPage: Page = { title: 'Connect Apps', name: 'apps', render: () => <AppsPage /> }

function AppsPage() {
  const gateway = useActiveGateway()
  const rest = (
    <>
      {gateway && <ThisIPhone key={gateway.id} gateway={gateway} />}
      <BrowserPictureGroup />
    </>
  )
  return gateway ? <PluginsPage key={gateway.id} gateway={gateway} after={rest} /> : <PageScroll>{rest}</PageScroll>
}

function ThisIPhone({ gateway }: { gateway: GatewayModel }) {
  const { push } = usePages()
  const { choices } = useModel(phoneAccess)
  if (gateway.isDemo || !phoneAccess.isAvailable) return null
  const sharing = Object.values(choices).filter((choice) => Object.values(choice).some(Boolean)).length
  return (
    <Group title="This iPhone" footer="Calendar, reminders, contacts and location, for each Bot.">
      <Row label="What Bots Can Use" symbol="iphone" value={sharing === 0 ? 'Off' : `${sharing} ${sharing === 1 ? 'Bot' : 'Bots'}`} opens onPress={() => push({ title: 'What Bots Can Use', name: 'phone_access', render: () => <BotsPhone gateway={gateway} /> })} />
    </Group>
  )
}

function BrowserPictureGroup() {
  const [picture, setPicture] = useState(savedBrowserPicture)
  const keep = (next: BrowserPicture) => {
    saveBrowserPicture(next)
    setPicture(next)
  }
  return (
    <Group title="Watching a Bot’s Browser" footer="Best is several times bigger than Standard. 2× is sharper and uses about four times the data.">
      <Picker
        label="Picture quality"
        value={picture.quality}
        options={[
          { value: 'dataSaver', label: 'Data Saver' },
          { value: 'standard', label: 'Standard' },
          { value: 'best', label: 'Best' }
        ]}
        onChange={(quality) => keep({ ...picture, quality })}
      />
      <Picker
        label="Pixel density"
        value={picture.density === 2 ? '2' : '1'}
        options={[
          { value: '1', label: '1×' },
          { value: '2', label: '2×' }
        ]}
        onChange={(density) => keep({ ...picture, density: density === '2' ? 2 : 1 })}
      />
    </Group>
  )
}

function BotsPhone({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const { push } = usePages()
  const { choices, phase, problem, saving } = useModel(phoneAccess)
  const bots = gateway.orderedContacts.filter((contact) => contact.kind === 'agent')
  const on = bots.filter((bot) => Object.values(choices[profileOf(bot)] ?? {}).some(Boolean))
  const open = (bot: Contact) => push({ title: bot.name, name: 'bot_phone', render: () => <PhonePage gateway={gateway} id={bot.id} /> })
  const stop = async () => {
    if (!(await confirm({ title: 'Turn everything off for every Bot?', message: 'They can’t use anything on this iPhone until you turn it on again.', action: 'Turn Off', destructive: true }))) return
    watch('phone.all_off', { bots: on.length })
    for (const bot of on) {
      const profile = profileOf(bot)
      for (const [key, isOn] of Object.entries(choices[profile] ?? {})) if (isOn) await phoneAccess.set(profile, key as never, false)
    }
  }
  return (
    <PageScroll>
      {(phase === 'missing' || problem) && (
        <Group>
          {phase === 'missing' && <Note tone="needsYou">Needs Hermes 0.23.6 or later, with its Hermes Mobile plugin on.</Note>}
          {problem && <Note tone="danger">{problem}</Note>}
        </Group>
      )}
      <Group footer="A Bot can use what you turn on even with the app closed, when Siri or a notification starts it.">
        {bots.map((bot) => (
          <Row key={bot.id} label={bot.name} leading={<BotAvatar contact={bot} size={34} />} value={phoneSummary(choices[profileOf(bot)])} opens onPress={() => open(bot)} />
        ))}
      </Group>
      {on.length > 0 && (
        <Group>
          <Row label="Turn Off for All" tone="danger" disabled={saving.size > 0} onPress={() => void stop()} />
        </Group>
      )}
    </PageScroll>
  )
}

