/**
 * Port of UsualUI/Thread/ConnectCard.swift and SignInPage.swift: the Bot asking to connect apps,
 * answered right in the chat. Connect opens each app's sign-in page in a new tab, and Hermes moves
 * the row when the vendor says you're done. The Bot's reply waits until every app is connected or
 * skipped, or five minutes pass.
 */
import { CircleCheck, Link2, LoaderCircle } from 'lucide-react'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ConnectionCard as Card, connectionOffer, isList } from '@/model/chat/connectionRequest'
import type { ConnectionTarget } from '@/model/apps/connectionTarget'
import { cn } from '@/lib/utils'
import { CardActions, CardButton, CardNote, CardSurface, CardTitle } from '@/features/thread/cards/Card'

const listFormat = new Intl.ListFormat(undefined, { type: 'conjunction' })

function cardTitle(card: Card, agentName: string): string {
  if (isList(card.request)) return `${agentName} wants you to connect apps`
  return `${agentName} wants to connect ${listFormat.format(card.request.targets.map((target) => target.title))}`
}

function cardNote(card: Card, agentName: string): string {
  const first = card.request.targets.find((target) => target.instructions)?.instructions
  if (first) return first
  if (card.request.targets.every((target) => target.kind === 'mcp')) return `You sign in on the app’s own page. Hermes keeps the sign-in on your gateway for ${agentName}.`
  return `You sign in on the app’s own page. Hermes keeps the account in your Nous Portal for ${agentName}.`
}

/** Opens an app's sign-in page in a new tab. It never comes back here (it ends on the vendor's done page), and Hermes reports the result. */
function openSignIn(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function ConnectCard({ thread, card, agentName }: { thread: ChatThread; card: Card; agentName: string }) {
  const request = card.request
  const canAnswer = thread.isAttached
  return (
    <CardSurface label={cardTitle(card, agentName)}>
      <CardTitle icon={Link2}>{cardTitle(card, agentName)}</CardTitle>
      {isList(request) ? (
        <>
          {request.suggested && request.suggested.length > 0 && <p className="text-[13px] text-ink">Suggested: {listFormat.format(request.suggested)}</p>}
          <CardNote>Connect them on {agentName}’s Apps page, then choose Done.</CardNote>
        </>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-border rounded-[14px] bg-pane">
            {request.targets.map((target) => (
              <ConnectRow
                key={target.name}
                target={target}
                isOpened={card.opened.includes(target.name)}
                isBusy={card.busy.includes(target.name)}
                canAnswer={canAnswer}
                connect={() => {
                  const url = thread.connect(target)
                  if (url) openSignIn(url)
                }}
                retry={() => thread.retryConnection(target)}
              />
            ))}
          </ul>
          <CardNote>{cardNote(card, agentName)}</CardNote>
        </>
      )}
      {!canAnswer && <CardNote>Reconnecting to the gateway. You can answer once it’s back.</CardNote>}
      {card.problem && <p className="text-[13px] text-danger">{card.problem}</p>}
      <CardActions>
        {isList(request) ? (
          <CardButton prominent disabled={!canAnswer} onClick={() => thread.finishConnecting()}>
            Done
          </CardButton>
        ) : (
          <CardButton disabled={!canAnswer} aria-description={`${agentName} goes on without these apps`} onClick={() => thread.skipConnection()}>
            Not now
          </CardButton>
        )}
      </CardActions>
    </CardSurface>
  )
}

function status(target: ConnectionTarget, isOpened: boolean): string | null {
  switch (target.state) {
    case 'connected':
      return 'Connected'
    case 'skipped':
      return 'Not now'
    case 'not_connected':
      return 'Not connected'
    case 'failed':
      return target.detail ? `Couldn’t connect: ${target.detail}` : 'Couldn’t connect. Try again.'
    case 'expired':
      return 'The sign-in link expired. Try again.'
    case 'pending':
    case 'initiated': {
      const offer = connectionOffer(target)
      if (offer.kind === 'elsewhere') return target.needsCredentials ? 'Needs details typed in. Set it up in the Hermes app.' : 'Set this up in the Hermes app.'
      // An MCP install or switch-on works on the gateway; a sign-in waits for its page.
      if (offer.kind === 'preparing') return target.kind === 'mcp' && target.action !== 'authorize' ? 'Connecting…' : 'Getting the sign-in page…'
      if (offer.kind === 'signIn' && isOpened) return 'Waiting for you to finish signing in…'
      return target.detail ?? null
    }
  }
}

/** One app on the card: its name, where it's at, and the one thing you can do about it. */
function ConnectRow({ target, isOpened, isBusy, canAnswer, connect, retry }: { target: ConnectionTarget; isOpened: boolean; isBusy: boolean; canAnswer: boolean; connect: () => void; retry: () => void }) {
  const offer = connectionOffer(target)
  const isProblem = target.state === 'failed' || target.state === 'expired'
  const line = status(target, isOpened)
  let action: React.ReactNode = null
  if (isBusy) action = <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-label="Sending" />
  else if (offer.kind === 'signIn')
    action = (
      <CardButton prominent={!isOpened} disabled={!canAnswer} aria-label={isOpened ? `Open ${target.title} sign-in again` : `Connect ${target.title}`} onClick={connect}>
        {isOpened ? 'Open Again' : 'Connect'}
      </CardButton>
    )
  else if (offer.kind === 'approve')
    action = (
      <CardButton prominent disabled={!canAnswer} aria-label={`Connect ${target.title}`} onClick={connect}>
        Connect
      </CardButton>
    )
  else if (offer.kind === 'retry')
    action = (
      <CardButton disabled={!canAnswer} aria-label={`Try connecting ${target.title} again`} onClick={retry}>
        Try Again
      </CardButton>
    )
  else if (offer.kind === 'preparing') action = <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-label="Working" />
  else if (target.state === 'connected') action = <CircleCheck className="size-5 text-online" aria-hidden="true" />
  return (
    <li className="flex items-center gap-2.5 px-3 py-2.5">
      <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-[8px] bg-selection text-[13px] font-semibold text-ink">
        {target.title.slice(0, 1)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13.5px] font-medium text-ink">{target.title}</span>
        {line && <span className={cn('text-[12.5px]', isProblem ? 'text-danger' : 'text-secondary-ink')}>{line}</span>}
      </span>
      {action}
    </li>
  )
}
