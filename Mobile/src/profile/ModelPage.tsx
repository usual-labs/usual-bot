/** The models a chat can switch to: its provider's first, the others folded until a search or a tap. */
import { useState } from 'react'
import { isBotDefault, modelGroups, shortModel } from '@/features/composer/modelChoices'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { stopwatch, watch } from '@/model/watch/watch'
import { confirm, sayProblem } from '../kit/dialogs'
import { openSheet } from '../kit/pages'
import { Foot, Group, PageScroll, Row, TextRow } from '../kit/rows'
import { useBot } from './useBot'

/** An expensive model asks for a yes first. */
async function switchTo(thread: ChatThread, model: string, provider: string, isConfirmed = false) {
  const ms = stopwatch()
  const result = await thread.setModel(model, provider, isConfirmed)
  watch('model.switched', { how: result.kind, ms: ms() })
  if (result.kind === 'failed') return sayProblem('Couldn’t change the model', result.message)
  if (result.kind === 'needsConfirmation' && (await confirm({ title: `Switch to ${shortModel(model)}?`, message: result.message, action: 'Switch', cancel: `Keep ${shortModel(thread.model?.name ?? '')}` }))) await switchTo(thread, model, provider, true)
}

async function makeDefault(thread: ChatThread, isConfirmed = false) {
  const result = await thread.makeModelDefault(isConfirmed)
  watch('model.default', { how: result.kind })
  if (result.kind === 'failed') return sayProblem('Couldn’t change the model', result.message)
  if (result.kind === 'needsConfirmation' && (await confirm({ title: `Make ${shortModel(thread.model?.name ?? '')} the default?`, message: result.message, action: 'Make Default' }))) await makeDefault(thread, true)
}

/** The chat's models, as a sheet over it. */
export function openModels(gateway: GatewayModel, id: string, thread: ChatThread) {
  openSheet({ title: 'Model', name: 'model', render: (close) => <ModelPage gateway={gateway} id={id} thread={thread} close={close} /> })
}

export function ModelPage({ gateway, id, thread: shared, close }: { gateway: GatewayModel; id: string; thread: ChatThread; close: () => void }) {
  const contact = useBot(gateway, id)
  const thread = useModel(shared)
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const { model } = thread
  if (!model || !contact) return <PageScroll />
  const row = (name: string, provider: string) => {
    const isChosen = name === model.name && provider === model.provider
    return (
      <Row
        key={`${provider}/${name}`}
        label={shortModel(name)}
        detail={isBotDefault(contact.details, name, provider) ? `${contact.name}’s default` : undefined}
        isOn={isChosen}
        onPress={() => {
          close()
          if (!isChosen) void switchTo(thread, name, provider)
        }}
      />
    )
  }
  const groups = modelGroups(thread.modelProviders, model, query)
  const isDefault = isBotDefault(contact.details, model.name, model.provider)
  return (
    <PageScroll>
      <Group>
        <TextRow label="Search models" isHidden placeholder="Search models" value={query} onChangeText={setQuery} clearButtonMode="while-editing" returnKeyType="search" />
      </Group>
      <Group footer="Changes this chat only.">
        <Row label={isDefault ? `${contact.name}’s default` : `Make Default for ${contact.name}`} detail={isDefault ? shortModel(model.name) : `${shortModel(model.name)} in its other chats, routines and rooms too`} symbol={isDefault ? 'checkmark.seal' : 'pin'} onPress={isDefault ? undefined : () => void makeDefault(thread)} />
      </Group>
      {thread.modelProviders.length === 0 ? (
        // The catalogue hasn't come, or can't: the model it has, at least.
        <Group>{row(model.name, model.provider)}</Group>
      ) : groups.length === 0 ? (
        <Foot>No models match “{query}”.</Foot>
      ) : (
        groups.map(({ provider, models }) => {
          const folds = provider.slug !== model.provider && query === ''
          if (folds && !opened.has(provider.slug)) {
            return (
              <Group key={provider.slug}>
                <Row label={provider.name} value={models.length === 1 ? '1 model' : `${models.length} models`} opens onPress={() => setOpened(new Set(opened).add(provider.slug))} hint="Shows them here" />
              </Group>
            )
          }
          return (
            <Group key={provider.slug} title={provider.name}>
              {models.map((name) => row(name, provider.slug))}
            </Group>
          )
        })
      )}
    </PageScroll>
  )
}
