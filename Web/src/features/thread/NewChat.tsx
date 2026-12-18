/**
 * Port of UsualUI/Thread/NewChat.swift: New Chat's confirmation and what it says when it couldn't
 * start, the quiet line at the top of a chat that started over, and an earlier chat, read-only.
 * Bot Chats only (`freshChat.ts`).
 */
import { LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { describeError } from '@/gateway/errors'
import { SheetForm } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import { dateText } from '@/features/thread/dateLabels'
import { NoticeLine } from '@/features/thread/FoldedLines'
import { ItemView } from '@/features/thread/ItemView'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { type EarlierChat, type EarlierTranscript, earlierChatTitle } from '@/model/chat/earlierChat'
import { readEarlierChat, startNewChat } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** Asks first, then starts a new chat with the Bot, and says why if it couldn't. */
export function askNewChat(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  shell.showDialog((close) => <NewChatDialog gateway={gateway} contact={contact} thread={thread} close={close} />)
}

function NewChatDialog({ gateway, contact, thread, close }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; close: () => void }) {
  const [starting, setStarting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const name = contact.name
  const start = () => {
    setStarting(true)
    // Open until it's done, so nothing is sent to the chat being retired meanwhile.
    startNewChat(gateway, contact, thread).then(
      () => {
        announce(`New chat with ${name}`)
        close()
      },
      (error: unknown) => {
        setStarting(false)
        setProblem(describeError(error))
      }
    )
  }
  if (problem !== null) {
    return (
      <AlertDialog open onOpenChange={(open) => !open && close()}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Couldn’t start a new chat</AlertDialogTitle>
            <AlertDialogDescription>{problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>OK</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !starting && close()}>
      <AlertDialogContent className="bg-floating shadow-float" onEscapeKeyDown={(event) => starting && event.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Start a new chat with {name}?</AlertDialogTitle>
          <AlertDialogDescription>{name} starts with a clean slate. The earlier chat stays readable.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="items-center">
          {starting && (
            <span role="status" className="mr-auto flex items-center gap-1.5 text-[12.5px] text-secondary-ink">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Starting…
            </span>
          )}
          <AlertDialogCancel disabled={starting}>Cancel</AlertDialogCancel>
          <Button type="button" onClick={start} disabled={starting}>
            New Chat
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The quiet line at the top of a chat that started over: when, and a way to read the one before. */
export function NewChatLine({ shell, gateway, contact }: { shell: ShellUI; gateway: GatewayModel; contact: Contact }) {
  const keeps = useModel(chatKeeps(gateway))
  const earlier = keeps.earlier(contact.id)[0]
  if (!earlier) return null
  const when = dateText(new Date(earlier.endedAt))
  return (
    <button
      type="button"
      title="Read the earlier chat"
      aria-label={`New chat, ${when}`}
      aria-description="Opens the earlier chat"
      onClick={() => showEarlierChat(shell, gateway, contact, earlier)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-md py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className="h-px flex-1 bg-secondary-ink/25" />
      <span className="shrink-0 text-[12px] text-secondary-ink">New chat · {when}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-secondary-ink/25" />
    </button>
  )
}

export function showEarlierChat(shell: ShellUI, gateway: GatewayModel, contact: Contact, earlier: EarlierChat) {
  shell.showDialog((close) => <EarlierChatSheet gateway={gateway} contact={contact} earlier={earlier} close={close} />)
}

/** An earlier chat, read-only: Hermes keeps it archived, and the Bot no longer sees it. */
function EarlierChatSheet({ gateway, contact, earlier, close }: { gateway: GatewayModel; contact: Contact; earlier: EarlierChat; close: () => void }) {
  const [transcript, setTranscript] = useState<EarlierTranscript | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(() => {
    setProblem(null)
    readEarlierChat(gateway, contact, earlier).then(setTranscript, (error: unknown) => setProblem(`Couldn’t open this chat: ${describeError(error)}`))
  }, [gateway, contact, earlier])
  useEffect(load, [load])
  const name = contact.name
  return (
    <SheetForm title={earlierChatTitle(earlier)} action={{ title: 'Done', perform: close }} wide>
      <p className="text-[12.5px] text-secondary-ink">Read only. {name} no longer sees this chat.</p>
      {transcript ? (
        <div className="flex flex-col gap-3.5">
          {transcript.isCut && <p className="text-[12.5px] text-secondary-ink">Only its newest messages show here.</p>}
          {transcript.items.length === 0 && <NoticeLine text="Nothing was said in this chat." />}
          {transcript.items.map((item) => (
            <ItemView key={item.id} item={item} scope={`earlier:${earlier.id}`} agentName={name} />
          ))}
        </div>
      ) : problem ? (
        <div className="flex flex-col items-start gap-2 text-[13px]">
          <p className="text-secondary-ink">{problem}</p>
          <Button type="button" variant="outline" size="sm" onClick={load}>
            Try Again
          </Button>
        </div>
      ) : (
        <div role="status" aria-label="Loading the earlier chat" className="flex justify-center py-5">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </SheetForm>
  )
}
