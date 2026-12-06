/**
 * Port of UsualUI/Profile/ConnectorsSection.swift: the apps the Bot reaches through your Nous
 * Portal account (Hermes's hosted connectors), on the Apps page under its MCP servers. Shown only
 * when the gateway offers them. The Apps page loads it: a section can be empty, with nothing to
 * hang a load on.
 */
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useModel } from '@/model/observable'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { ProfileFailure, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { openSignInPage } from '@/features/apps/signInPage'

export function ConnectorsSection({ list: shared, agentName }: { list: ConnectorList; agentName: string }) {
  const list = useModel(shared)
  if (list.phase === 'loading' || list.phase === 'unavailable') return null
  if (list.phase === 'failed') {
    return (
      <ProfileSection title="Connected accounts">
        <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />
      </ProfileSection>
    )
  }
  return (
    <ProfileSection
      title="Connected accounts"
      footer={`These sign in through your Nous Portal account, which Hermes uses for ${agentName}. ${agentName} can also ask to connect one from the chat.`}
    >
      {list.connectors.length === 0 && <ProfileNote>No apps to connect yet.</ProfileNote>}
      {list.connectors.map((connector) => (
        <ConnectorRow key={connector.slug} connector={connector} list={list} />
      ))}
      {list.notice && <ProfileNote>{list.notice}</ProfileNote>}
      {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
    </ProfileSection>
  )
}

function ConnectorRow({ connector, list }: { connector: Connector; list: ConnectorList }) {
  const [confirming, setConfirming] = useState(false)
  const connecting = list.connecting.get(connector.slug)
  const isProblem = connecting?.kind === 'failed' || (connector.statusReason !== undefined && !connector.isConnected)
  const status =
    connecting?.kind === 'starting'
      ? 'Getting the sign-in page…'
      : connecting?.kind === 'waiting'
        ? 'Waiting for you to finish signing in…'
        : connecting?.kind === 'failed'
          ? connecting.message
          : connector.isConnected
            ? 'Connected'
            : (connector.statusReason ?? connector.summary)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-selection text-[13px] font-semibold text-ink" aria-hidden="true">
        {connector.name.charAt(0)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[14px] text-ink">{connector.name}</span>
        {/* A problem shows whole: it says what to do next. */}
        {status && <span className={`text-[12.5px] ${isProblem ? 'text-danger' : 'line-clamp-2 text-secondary-ink'}`}>{status}</span>}
      </span>
      {connecting?.kind === 'starting' || list.disconnecting.has(connector.slug) ? (
        <LoaderCircle
          className="size-4 animate-spin text-secondary-ink"
          role="status"
          aria-label={connecting ? `Connecting ${connector.name}` : `Disconnecting ${connector.name}`}
        />
      ) : connecting?.kind === 'waiting' ? (
        <Button type="button" variant="outline" size="xs" onClick={() => void list.cancelConnecting(connector)} aria-label={`Stop connecting ${connector.name}`}>
          Stop
        </Button>
      ) : connector.isConnected ? (
        <Button type="button" variant="outline" size="xs" onClick={() => setConfirming(true)} aria-label={`Disconnect ${connector.name}`}>
          Disconnect
        </Button>
      ) : (
        <Button
          type="button"
          size="xs"
          aria-label={`Connect ${connector.name}`}
          onClick={() => {
            // The demo opens no page.
            const open = list.isDemo ? () => undefined : openSignInPage()
            void list.connect(connector, open)
          }}
        >
          Connect
        </Button>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {connector.name}?</AlertDialogTitle>
            <AlertDialogDescription>The account is removed from your Nous Portal, so every Bot that uses it loses it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-on-color hover:bg-danger/90" onClick={() => void list.disconnect(connector)}>
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
