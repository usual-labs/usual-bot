/**
 * Port of UsualUI/Profile/AppsView.swift: the Bot's apps, the MCP servers its profile uses, each
 * with a switch. Opening one shows its tools; New App brings one in from Hermes's catalog or by
 * address. The apps it reaches through the Nous Portal follow, when the gateway offers them.
 */
import { Globe, LoaderCircle, Plus, Puzzle, SquareTerminal, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useModel } from '@/model/observable'
import type { ConnectorList } from '@/model/apps/ConnectorList'
import { isFromPlugin, type MCPServer, serverLocation } from '@/model/apps/mcpServer'
import { type MCPServerList, serverStatus } from '@/model/apps/MCPServerList'
import { ProfileFailure, ProfileForm, ProfileLoading, ProfileNote, ProfileSection, RowSwitch, SectionAction } from '@/features/profile/ProfileParts'
import { AppAdd } from '@/features/apps/AppAdd'
import { AppDetail } from '@/features/apps/AppDetail'
import { ConnectorsSection } from '@/features/apps/ConnectorsSection'

export function appIcon(server: MCPServer): LucideIcon {
  if (isFromPlugin(server)) return Puzzle
  return server.url ? Globe : SquareTerminal
}

export function AppsPage({ list: shared, connectors, agentName, online }: { list: MCPServerList; connectors: ConnectorList | null; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    if (!online) return
    // The connected accounts' section can be empty, with nothing to hang its own load on.
    void list.refresh()
    void connectors?.refresh()
  }, [list, connectors, online])
  const open = selected ? list.server(selected) : null
  return (
    <ProfileForm>
      <ProfileSection
        title="Connected"
        action={<SectionAction label="New App" icon={Plus} onClick={() => setAdding(true)} disabled={list.phase !== 'ready'} />}
        footer={`Apps connect ${agentName} to other services through MCP servers on your gateway. Hermes runs them, and ${agentName} uses their tools in chat.`}
      >
        {list.phase === 'loading' && <ProfileLoading label="Loading apps" />}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            {list.needsApply && <ApplyNote list={list} agentName={agentName} />}
            {list.servers.length === 0 && <ProfileNote>No apps yet. Add one to give {agentName} more tools.</ProfileNote>}
            {list.servers.map((server) => (
              <AppRow key={server.name} server={server} list={list} open={() => setSelected(server.name)} />
            ))}
            {list.notice && <ProfileNote>{list.notice}</ProfileNote>}
            {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
          </>
        )}
      </ProfileSection>
      {connectors && <ConnectorsSection list={connectors} agentName={agentName} />}
      {open && <AppDetail list={list} server={open} agentName={agentName} close={() => setSelected(null)} />}
      {adding && (
        <AppAdd
          list={list}
          connectorNames={new Map((connectors?.connectors ?? []).map((connector) => [connector.slug, connector.name]))}
          close={(signInNext) => {
            setAdding(false)
            // A server just added that wants signing in opens once the add sheet has gone.
            if (signInNext) setSelected(signInNext)
          }}
        />
      )}
    </ProfileForm>
  )
}

/** Says a change hasn't reached running chats yet, and offers to apply it to the open one. */
function ApplyNote({ list, agentName }: { list: MCPServerList; agentName: string }) {
  const [applying, setApplying] = useState(false)
  return (
    <div className="flex flex-col items-start gap-2 px-3.5 py-2.5 text-[13.5px] text-ink">
      <p>Saved on the gateway. {agentName} gets the change in its next session.</p>
      {list.canApplyNow && (
        <>
          <p className="text-[12.5px] text-secondary-ink">
            To use it in the open chat now, apply it. {agentName}’s next reply costs more, since the whole conversation is sent again.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={applying}
            onClick={async () => {
              setApplying(true)
              await list.applyNow()
              setApplying(false)
            }}
          >
            {applying && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            Apply to the Open Chat
          </Button>
        </>
      )}
    </div>
  )
}

function AppRow({ server, list, open }: { server: MCPServer; list: MCPServerList; open: () => void }) {
  const Icon = appIcon(server)
  const status = serverStatus(list, server)
  const location = serverLocation(server)
  return (
    <div className="flex items-center gap-3 px-3.5 py-2.5">
      {/* Its own button, so a click on the switch doesn't open the app too. */}
      <button
        type="button"
        onClick={open}
        aria-description="Shows its tools and settings"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Icon className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={`truncate text-[14px] ${server.enabled ? 'text-ink' : 'text-secondary-ink'}`}>{server.name}</span>
          {/* A problem shows whole: it says what to do next. */}
          <span className={`text-[12.5px] ${status.isProblem ? '' : 'line-clamp-2'}`}>
            {location && <span className="text-secondary-ink">{location}</span>}
            {location && status.words && <span className="text-secondary-ink"> · </span>}
            {status.words && <span className={status.isProblem ? 'text-danger' : 'text-secondary-ink'}>{status.words}</span>}
          </span>
        </span>
      </button>
      {isFromPlugin(server) ? (
        <span className="text-[12.5px] text-secondary-ink" title={`Comes with the ${server.plugin} plugin, so it can’t be changed here`}>
          Plugin
        </span>
      ) : (
        <RowSwitch label={server.name} checked={server.enabled} onChange={(on) => void list.setEnabled(on, server)} />
      )}
    </div>
  )
}
