/**
 * The main window's side of the trials (desk.ts): it keeps the record, sends what the ⌥Space panel
 * and push to talk hand it, and tells the menu bar item what the Bots are doing. The main window is
 * hidden rather than closed, so this goes on while no window shows.
 */
import { chatPreferences } from '@/features/settings/chatPreferences'
import { openOwnLink } from '@/features/shell/appLinks'
import { answerAsk } from '@/features/trials/asks'
import { openDesk } from '@/features/trials/desk'
import { answerWaiting, glanceOf, panelState } from '@/features/trials/glance'
import { QuickChat } from '@/features/trials/quickChat'
import { looksOf, picturesOf, rosterOf } from '@/features/trials/roster'
import { deliverShared } from '@/features/trials/sharedDelivery'
import { matchTalkKeys, talkKey } from '@/features/trials/talkKeys'
import { pillBars } from '@/features/voice/waveform'
import type { AppModel } from '@/model/AppModel'
import type { Observable } from '@/model/observable'
import type { SharedItem } from '@/model/share/shared'
import { followRanking } from '@/model/share/shareRanking'
import { PushToTalk } from '@/model/voice/pushToTalk'
import { pushToTalkChoices } from '@/model/voice/pushToTalkKey'
import { readAloudModel } from '@/model/voice/readAloud'
import { macTrials } from '@/model/watch/macTrials'
import { noMeasures, type TrialRun, Trials } from '@/model/watch/trials'
import { watch } from '@/model/watch/watch'
import type { DesktopIncoming, DesktopTrials } from '@shared/desktopTrials'

/** The runs in the app's data folder; what isn't one is left out, as a file cut short shouldn't stop the app. */
export function savedRuns(text: string | null): TrialRun[] {
  try {
    const raw: unknown = JSON.parse(text ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((run: Partial<TrialRun> | null): run is TrialRun => typeof run?.key === 'string' && typeof run.trial === 'string' && typeof run.started === 'number')
      .map((run) => ({ ...run, ended: run.ended ?? null, verdict: run.verdict ?? null, note: run.note ?? '', measures: { ...noMeasures(), ...run.measures } }))
  } catch {
    return []
  }
}

const kept = new WeakMap<DesktopTrials, Promise<Trials>>()

/** One for the page's life: a run goes on whatever the page shows. */
function keptTrials(bridge: DesktopTrials): Promise<Trials> {
  let made = kept.get(bridge)
  if (!made) {
    made = bridge.readRuns().then((text) => {
      const runs = savedRuns(text)
      return new Trials(macTrials, { read: () => runs, write: (now) => bridge.writeRuns(JSON.stringify(now)) })
    })
    kept.set(bridge, made)
  }
  return made
}

export interface MainDeskParts {
  bridge: DesktopTrials
  app: AppModel
  navigate: (path: string) => void
  /** Shared without saying who to, or to a chat that's gone (`problem` says so): the person picks. */
  choose: (item: SharedItem, problem?: string) => void
}

/** Returns the way to stop. */
export function runMainDesk({ bridge, app, navigate, choose }: MainDeskParts): () => void {
  const stops: Array<() => void> = []
  let trials: Trials | null = null
  let over = false

  // The panel, the menu bar item and the widget
  let panelBefore = ''
  let glanceBefore = ''
  let telling: ReturnType<typeof setTimeout> | null = null
  const tellPanel = (always = false) => {
    if (telling) clearTimeout(telling)
    telling = null
    followWaiting()
    tellRoster()
    const panel = panelState(app)
    const glance = JSON.stringify(glanceOf(panel))
    if (glance !== glanceBefore) {
      glanceBefore = glance
      bridge.setGlance(glanceOf(panel))
    }
    // Pictures are long: how long is enough to tell a new one.
    const now = JSON.stringify([panel.online, panel.bots.map(({ picture, ...bot }) => [bot, picture?.length]), glance])
    if (now === panelBefore && !always) return
    panelBefore = now
    desk.say({ to: 'others', is: 'panel', panel })
  }
  const tellSoon = () => (telling ??= setTimeout(tellPanel, 300))
  // A chat that asked twice says when one is answered; the gateway only when it stops needing you.
  const asking = new Map<Observable, () => void>()
  const followWaiting = () => {
    const { active } = app
    const chats = new Set((active?.orderedContacts ?? []).filter((contact) => contact.activity === 'needsYou').map(({ id }) => active?.existingThread(id) ?? active?.rooms.get(id)))
    for (const [chat, stop] of asking) {
      if (chats.has(chat as never)) continue
      stop()
      asking.delete(chat)
    }
    for (const chat of chats) if (chat && !asking.has(chat)) asking.set(chat, chat.subscribe(tellSoon))
  }
  let followed: Array<() => void> = []
  let active = app.active
  const follow = () => {
    followed.forEach((stop) => stop())
    active = app.active
    followed = active ? [active.subscribe(tellSoon), active.pictures.subscribe(tellSoon), followRanking(active)] : []
  }
  follow()
  stops.push(
    app.subscribe(() => {
      if (app.active !== active) follow()
      tellSoon()
    }),
    chatPreferences.subscribe(tellSoon),
    () => followed.forEach((stop) => stop()),
    () => asking.forEach((stop) => stop())
  )

  // Push to talk
  const talk = new PushToTalk(() => app.active, () => readAloudModel.inCall, pushToTalkChoices)
  const tellPill = () => {
    const { phase, recipientName, words, listeningProblem } = talk
    desk.say({ to: 'others', is: 'pill', pill: { phase, recipientName, words, listeningProblem, levels: talk.levels.slice(-pillBars), keyName: talkKey.get()?.shortLabel ?? '' } })
  }
  matchTalkKeys(bridge)
  let phase = talk.phase.kind
  stops.push(
    talk.subscribe(() => {
      tellPill()
      if (talk.phase.kind === phase) return
      phase = talk.phase.kind
      watch('talk.phase', { phase, chars: talk.words.length })
      bridge.setTalking(phase !== 'idle')
    }),
    bridge.onTalk((step) => talk[step]()),
    () => talk.cancel()
  )

  // Sending
  const chat = new QuickChat(
    () => app.active,
    (message) => desk.say(message)
  )
  const open = (path: string) => bridge.open(path)
  const incoming = (item: DesktopIncoming) => {
    watch('incoming.goes', { to: item.to ? 'chat' : 'choose' })
    // Sending still works while the app is locked, as it shows nothing.
    void deliverShared(item, { app, choose, open }, location.pathname + location.search)
  }
  if (bridge.onAsk) stops.push(bridge.onAsk((ask) => void answerAsk(ask, { app, open }).then((answer) => bridge.answerAsk?.(ask.id, answer))))

  // Who there is, for the extensions
  let rosterBefore = ''
  let looksBefore = ''
  let drawing = Promise.resolve()
  const tellRoster = () => {
    const roster = rosterOf(app)
    const said = JSON.stringify(roster)
    if (roster && said !== rosterBefore) {
      rosterBefore = said
      bridge.setRoster?.(roster)
    }
    const looks = looksOf(app)
    if (!bridge.setPictures || looks === looksBefore || !roster) return
    looksBefore = looks
    // One pass at a time, and only the last one's pictures.
    drawing = drawing.then(async () => {
      const pictures = await picturesOf(app)
      if (looks === looksBefore && !over) bridge.setPictures?.(pictures)
    })
  }

  // The trials
  let runningBefore = ''
  const tellTrials = () => {
    if (!trials) return
    desk.say({ to: 'others', is: 'trials', runs: trials.runs })
    const trial = trials.running ? trials.trial(trials.running.trial) : null
    const running = trial ? { number: trial.number, title: trial.title } : null
    if (JSON.stringify(running) === runningBefore) return
    runningBefore = JSON.stringify(running)
    bridge.setRunning(running)
  }

  const desk = openDesk('main', (message) => {
    switch (message.do) {
      case 'hello':
        tellPanel(true)
        tellTrials()
        return tellPill()
      case 'send':
        return void chat.send(message)
      case 'takeBack':
        return chat.takeBack(message.id)
      case 'newMessage':
        return chat.newMessage()
      case 'answerRow':
        return void answerWaiting(app, message.answer)
      case 'answerApproval':
        return chat.answerApproval(message.id, message.choice)
      case 'answerQuestion':
        return chat.answerQuestion(message.id, message.answers)
      case 'startTrial':
        return trials?.start(message.trial)
      case 'mark':
        return trials?.mark()
      case 'endTrial':
        return trials?.end(message.verdict, message.note)
    }
  })
  void keptTrials(bridge).then((made) => {
    if (over) return
    trials = made
    stops.push(made.subscribe(tellTrials))
    tellTrials()
  })
  if (bridge.onAnswer) stops.push(bridge.onAnswer((answer) => watch('waiting.answered', { from: 'menubar', choice: answer.choice, found: answerWaiting(app, answer) })))
  stops.push(bridge.onMark(() => trials?.mark()), bridge.onOpen(navigate))
  if (bridge.onLink) stops.push(bridge.onLink((link) => void openOwnLink(link, 'system')))
  // Last: it says the page is ready, and the app hands over what waited.
  stops.push(bridge.onIncoming(incoming))
  tellPanel()

  return () => {
    over = true
    if (telling) clearTimeout(telling)
    chat.newMessage()
    stops.forEach((stop) => stop())
    desk.close()
  }
}
