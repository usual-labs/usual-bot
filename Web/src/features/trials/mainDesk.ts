/**
 * The main window's side of the trials (desk.ts): it keeps the record, sends what the ⌥Space panel
 * and push to talk hand it, and tells the menu bar item what the Bots are doing. The main window is
 * hidden rather than closed, so this goes on while no window shows.
 */
import { attachmentsFrom } from '@/features/composer/attachments'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { contactPath } from '@/features/shell/routes'
import { type FromMain, openDesk, type ToMain } from '@/features/trials/desk'
import { glanceOf, panelState } from '@/features/trials/glance'
import { quickSend } from '@/features/trials/quickSend'
import { talkKey } from '@/features/trials/talkKeys'
import type { AppModel } from '@/model/AppModel'
import type { Contact } from '@/model/contact'
import type { SharedItem } from '@/model/share/shared'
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
  /** Shared without saying who to: the person picks. */
  choose: (item: SharedItem) => void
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
  let followed: Array<() => void> = []
  let active = app.active
  const follow = () => {
    followed.forEach((stop) => stop())
    active = app.active
    followed = active ? [active.subscribe(tellSoon), active.pictures.subscribe(tellSoon)] : []
  }
  follow()
  stops.push(
    app.subscribe(() => {
      if (app.active !== active) follow()
      tellSoon()
    }),
    chatPreferences.subscribe(tellSoon),
    () => followed.forEach((stop) => stop())
  )

  // Push to talk
  const talk = new PushToTalk(() => app.active, () => readAloudModel.inCall, pushToTalkChoices)
  const tellPill = () => {
    const { phase, recipientName, words, listeningProblem } = talk
    desk.say({ to: 'others', is: 'pill', pill: { phase, recipientName, words, listeningProblem, levels: talk.levels.slice(-40), keyName: talkKey.get()?.shortLabel ?? '' } })
  }
  let phase = talk.phase.kind
  stops.push(
    talk.subscribe(() => {
      tellPill()
      if (talk.phase.kind === phase) return
      phase = talk.phase.kind
      watch('talk.phase', { phase, chars: talk.words.length })
      bridge.setTalking(phase !== 'idle')
    }),
    bridge.onTalk((step) => {
      // The page's own push to talk hears the same key while this window has the keyboard.
      const code = talkKey.get()?.code
      if (step === 'begin' && code && document.hasFocus() && pushToTalkChoices.key === code) return
      talk[step]()
    }),
    () => talk.cancel()
  )

  // Sending
  let stopReply: (() => void) | null = null
  const send = async (contact: Contact, text: string, files: File[], heard: (path: string, reply: Extract<FromMain, { is: 'reply' }>['reply']) => void) => {
    const gateway = app.active
    if (!gateway) return
    const path = contactPath(gateway.id, contact.id)
    const pictures = await attachmentsFrom(files)
    stopReply?.()
    stopReply = quickSend(gateway, contact, text, pictures, (reply) => heard(path, reply))
  }
  const fromPanel = (message: Extract<ToMain, { do: 'send' }>) => {
    const contact = app.active?.orderedContacts.find((candidate) => candidate.id === message.bot)
    const tell = (path: string, reply: Extract<FromMain, { is: 'reply' }>['reply']) => desk.say({ to: 'others', is: 'reply', id: message.id, path, reply })
    if (!contact) return tell('/', { state: 'failed', words: 'That Bot isn’t here any more. Pick another.' })
    void send(contact, message.text, message.pictures.map(({ name, data }) => new File([data], name, { type: data.type })), tell)
  }
  const incoming = ({ text, files, bot }: DesktopIncoming) => {
    const wanted = bot?.trim().toLocaleLowerCase()
    const contact = wanted ? app.active?.orderedContacts.find((candidate) => candidate.id === bot || candidate.name.toLocaleLowerCase() === wanted) : undefined
    const all = files.map(({ name, data }) => new File([data as BlobPart], name))
    watch('incoming.goes', { to: contact ? 'bot' : 'choose' })
    if (contact) return void send(contact, text, all, () => undefined)
    choose({ text, files: all })
    bridge.open(location.pathname + location.search)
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
        return fromPanel(message)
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
  stops.push(bridge.onMark(() => trials?.mark()), bridge.onOpen(navigate), bridge.onIncoming(incoming))
  tellPanel()

  return () => {
    over = true
    if (telling) clearTimeout(telling)
    stopReply?.()
    stops.forEach((stop) => stop())
    desk.close()
  }
}
