import '../src/phone/globals'
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native'
import { ActionSheetIOS } from 'react-native'
import type { MenuEntry } from '@/components/menu'
import { rowMenuEntries } from '@/features/sidebar/rowMenu'
import type { AppModel } from '@/model/AppModel'
import { AppProvider } from '@/model/react'
import App from '../App'
import { startDemo } from '../src/brain'
import { menuItems } from '../src/kit/Menu'
import { icon } from '../src/kit/symbols'
import { ChatRow } from '../src/list/ChatRow'
import { fitTiles, PinnedTiles } from '../src/list/PinnedTiles'

let app: AppModel
beforeEach(() => {
  app = startDemo()
})
afterEach(() => app.stop())

const labels = (entries: MenuEntry[]): string[] => entries.flatMap((entry) => ('label' in entry ? [entry.label] : []))
const menuOf = (id: string) => rowMenuEntries({ gateway: app.active!, contact: app.active!.sidebarContacts.find((contact) => contact.id === id)!, pinned: [], newSection: () => {}, failed: () => {}, removed: () => {} })

it('has the pinned chats, the sections with their chats, and the snoozed one folded', async () => {
  await render(<App app={app} />)
  const { active } = app
  for (const { name } of active!.sections.sections) expect(await screen.findByLabelText(`${name}, Open`)).toBeTruthy()
  for (const contact of active!.sidebarContacts) {
    if (contact.snoozedUntil === undefined) expect(screen.getByText(contact.name)).toBeTruthy()
  }
  expect(screen.queryByText('Tutor')).toBeNull()

  // Folding a section takes its chats out of the list.
  const block = active!.blocks.find((other) => other.section && other.contacts.length > 0)!
  await fireEvent.press(screen.getByLabelText(`${block.section!.name}, Open`))
  expect(screen.queryByText(block.contacts[0]!.name)).toBeNull()
})

it('answers what waits on you from its sheet', async () => {
  await render(<App app={app} />)
  await fireEvent.press(await screen.findByLabelText(/^Waiting on you, \d+ waiting$/))
  const before = (await screen.findAllByText('Allow Once')).length
  await act(async () => fireEvent.press(screen.getAllByText('Allow Once')[0]!))
  expect(screen.queryAllByText('Allow Once')).toHaveLength(before - 1)
})

it('has the web’s menu for a chat, with the phone’s own words and choices', () => {
  const words = labels(menuOf('forge'))
  expect(words).toEqual(expect.arrayContaining(['Notifications', 'Hide Bot', 'Rename', 'Change Picture', 'Delete Bot']))
  // The web's own page links aren't here.
  expect(words).not.toContain('Open in New Window')
  const room = app.active!.sidebarContacts.find((contact) => contact.kind === 'room')!
  expect(labels(menuOf(room.id))).toEqual(expect.arrayContaining(['Rename Room', 'Delete Room']))
  expect(JSON.stringify(menuOf('forge'))).not.toContain('this browser')
})

it('opens a chat on a tap, and not when a hold for its menu ends', async () => {
  jest.useFakeTimers()
  try {
    const contact = app.active!.sidebarContacts.find(({ id }) => id === 'forge')!
    const open = jest.fn()
    const user = userEvent.setup()
    for (const chat of [
      <ChatRow key="row" gateway={app.active!} contact={contact} members={[]} menu={menuOf('forge')} onOpen={open} />,
      <PinnedTiles key="tile" contacts={[contact]} membersOf={() => []} menu={() => menuOf('forge')} onOpen={open} />
    ]) {
      open.mockClear()
      const { unmount } = await render(<AppProvider app={app}>{chat}</AppProvider>)
      await user.longPress(screen.getByText(contact.name), { duration: 800 })
      expect(open).not.toHaveBeenCalled()
      await user.press(screen.getByText(contact.name))
      expect(open).toHaveBeenCalledTimes(1)
      await unmount()
    }
  } finally {
    jest.useRealTimers()
  }
})

it('has Snooze and Pin behind a swipe, and Hide only in the menu', async () => {
  const contact = app.active!.sidebarContacts.find(({ id, isPinned, snoozedUntil }) => id === 'forge' && !isPinned && snoozedUntil === undefined)!
  await render(
    <AppProvider app={app}>
      <ChatRow gateway={app.active!} contact={contact} members={[]} menu={menuOf('forge')} onOpen={() => {}} />
    </AppProvider>
  )
  const hidden = { includeHiddenElements: true }
  expect(screen.queryByText('Hide', hidden)).toBeNull()
  expect(screen.getByText('Snooze', hidden)).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByText('Pin', hidden)))
  expect(app.active!.sidebarContacts.find(({ id }) => id === 'forge')!.isPinned).toBe(true)
})

it('gives iOS a menu in groups, and does what was picked', () => {
  const picked = jest.fn()
  const { items, chosen } = menuItems([
    { kind: 'item', label: 'Copy', icon: icon('doc.on.doc'), onSelect: picked },
    { kind: 'separator' },
    { kind: 'sub', label: 'Snooze', entries: [{ kind: 'item', label: 'For an Hour', onSelect: picked }] },
    { kind: 'note', label: 'Snoozes stay on this iPhone' }
  ])
  expect(items).toMatchObject([
    { isInline: true, items: [{ title: 'Copy', symbol: 'doc.on.doc' }] },
    { isInline: true, items: [{ title: 'Snooze', items: [{ title: 'For an Hour' }] }, { title: 'Snoozes stay on this iPhone', isDisabled: true }] }
  ])
  chosen.get(items[1]!.items![0]!.items![0]!.id)!()
  expect(picked).toHaveBeenCalledTimes(1)
})

it('fits tiles as the iPhone app does', () => {
  expect(fitTiles(3, 361)).toEqual({ perRow: 3, tile: 115 })
  expect(fitTiles(2, 361).tile).toBe(140)
  expect(fitTiles(7, 361).perRow).toBe(3)
})

it('makes a room of the Bots you pick', async () => {
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((options, pick) => pick(options.options.indexOf('New Room')))
  await render(<App app={app} />)
  await fireEvent.press(await screen.findByLabelText('New'))
  sheet.mockRestore()
  await screen.findByText('Pick two to six Bots.', { exact: false })
  const rooms = app.active!.sidebarContacts.filter((contact) => contact.kind === 'room').length
  for (const name of ['Atlas', 'Forge']) await fireEvent.press(screen.getAllByText(name).at(-1)!)
  await act(async () => fireEvent.press(screen.getByText('Create')))
  expect(app.active!.sidebarContacts.filter((contact) => contact.kind === 'room')).toHaveLength(rooms + 1)
})

it('says so over the list while the plugin is updated, and once it is', async () => {
  await render(<App app={app} />)
  await screen.findByLabelText('Settings')
  const { plugin } = app.active!
  await act(async () => plugin.keep({ kind: 'updating' }))
  expect(await screen.findByLabelText('Updating the plugin…')).toBeTruthy()
  await act(async () => plugin.keep({ kind: 'done' }))
  expect(await screen.findByLabelText('Plugin updated')).toBeTruthy()
  await act(async () => plugin.keep(null))
  expect(screen.queryByLabelText('Plugin updated')).toBeNull()
})
