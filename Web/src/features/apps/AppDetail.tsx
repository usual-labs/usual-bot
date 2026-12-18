/**
 * Port of UsualUI/Profile/AppDetailSheet.swift: one app, where it runs, its switch, its tools from
 * a connection test (each with a switch where Hermes takes them), sign-in when it uses the
 * provider's page, and removing it.
 */
import { LoaderCircle } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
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
import { Switch } from '@/components/ui/switch'
import { useModel } from '@/model/observable'
import { isFromPlugin, type MCPServer, type MCPTool, usesSignIn } from '@/model/apps/mcpServer'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { checkToolSwitches, setTool, switchesTools, toolAllowed, toolEffectWords } from '@/model/apps/mcpTools'
import { cancelSignIn, signIn } from '@/model/apps/mcpSignIn'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { appIcon } from '@/features/apps/AppsPage'
import { openSignInPage } from '@/features/apps/signInPage'

export function AppDetail({ list: shared, server: opened, agentName, close }: { list: MCPServerList; server: MCPServer; agentName: string; close: () => void }) {
  const list = useModel(shared)
  // The server as the list has it now, so the switch and status stay current.
  const server = list.server(opened.name) ?? opened
  const [removing, setRemoving] = useState(false)
  const switchId = useId()
  const check = list.checks.get(server.name)
  // Show its tools straight away, unless it's off or already tested.
  useEffect(() => {
    void checkToolSwitches(shared)
    if (opened.enabled && !shared.checks.has(opened.name)) void shared.test(opened)
  }, [shared, opened])
  const Icon = appIcon(server)
  const plugin = isFromPlugin(server)
  const switches = switchesTools(list, server)
  return (
    <SheetForm
      title={server.name}
      action={{ title: 'Done', perform: close }}
      extra={
        !plugin && (
          <Button type="button" variant="ghost" size="sm" className="text-danger" onClick={() => setRemoving(true)}>
            Remove…
          </Button>
        )
      }
    >
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-selection text-secondary-ink" aria-hidden="true">
          <Icon className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-col gap-1 text-[12.5px] text-secondary-ink">
          <p className="break-all select-text">{server.url ?? [server.command ?? '', ...server.args].join(' ')}</p>
          {server.plugin &&
            (switches ? (
              <p>Comes with the {server.plugin} plugin. Only its tools can be switched here.</p>
            ) : (
              <p>Comes with the {server.plugin} plugin, so it can’t be changed or removed here.</p>
            ))}
        </div>
      </div>
      {!plugin && (
        <label htmlFor={switchId} className="flex items-center justify-between gap-3 text-[14px] text-ink">
          Available to {agentName}
          <Switch id={switchId} checked={server.enabled} onCheckedChange={(on) => void list.setEnabled(on, server)} />
        </label>
      )}
      {usesSignIn(server) && !plugin && (
        <SheetSection title="Sign-in">
          <SignIn list={list} server={server} />
        </SheetSection>
      )}
      <SheetSection
        title="Tools"
        footer={server.envNames.length > 0 && `Keys saved on the gateway: ${server.envNames.join(', ')}`}
      >
        <div aria-live="polite" className="flex flex-col gap-2 text-[13px]">
          {check?.kind === 'running' && (
            <p className="flex items-center gap-2 text-secondary-ink">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Connecting from the gateway…
            </p>
          )}
          {check?.kind === 'passed' && check.tools.length === 0 && <p className="text-secondary-ink">It connected, but offers no tools.</p>}
          {check?.kind === 'passed' &&
            check.tools.map((tool) =>
              switches ? (
                <ToolSwitch key={tool.name} tool={tool} on={toolAllowed(server.toolFilter, tool.name)} change={(on) => void setTool(list, tool.name, on, server)} />
              ) : (
                <ToolLabel key={tool.name} tool={tool} lines={3} />
              )
            )}
          {check?.kind === 'failed' && <p className="text-danger select-text">{check.message}</p>}
          {!check && <p className="text-secondary-ink">{server.enabled ? 'Test the connection to see its tools.' : 'It’s off. Test the connection to see its tools.'}</p>}
        </div>
        <Button type="button" variant="outline" size="sm" className="self-start" disabled={check?.kind === 'running'} onClick={() => void list.test(server)}>
          Test Connection
        </Button>
      </SheetSection>
      {list.problem && (
        <p className="text-[13px] text-danger" role="alert">
          {list.problem}
        </p>
      )}
      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{server.name}”?</AlertDialogTitle>
            <AlertDialogDescription>{agentName} loses its tools. A key or sign-in saved for it stays on the gateway.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-danger text-on-color hover:bg-danger/90"
              onClick={async () => {
                if (await list.remove(server)) close()
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SheetForm>
  )
}

/** A tool's name, what its server says it does to things, and its description. */
function ToolLabel({ tool, lines, id }: { tool: MCPTool; lines: 1 | 3; id?: string }) {
  const effect = toolEffectWords(tool.effect)
  return (
    <span id={id} className="flex min-w-0 flex-col gap-0.5">
      <span className="flex items-baseline gap-1.5">
        <span className="font-mono text-[13px] break-all text-ink">{tool.name}</span>
        {effect && <span className="shrink-0 text-[11.5px] text-secondary-ink">{effect}</span>}
      </span>
      {tool.description && <span className={`${lines === 1 ? 'line-clamp-1' : 'line-clamp-3'} text-[12.5px] text-secondary-ink`}>{tool.description}</span>}
    </span>
  )
}

function ToolSwitch({ tool, on, change }: { tool: MCPTool; on: boolean; change: (on: boolean) => void }) {
  const id = useId()
  return (
    <label className="flex items-center justify-between gap-3">
      <ToolLabel tool={tool} lines={1} id={id} />
      <Switch aria-labelledby={id} checked={on} onCheckedChange={change} />
    </label>
  )
}

function SignIn({ list, server }: { list: MCPServerList; server: MCPServer }) {
  const state = list.signIns.get(server.name)
  const button = (title: string) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      onClick={() => {
        // The demo has no provider page to open.
        const open = list.isDemo ? () => undefined : openSignInPage()
        void signIn(list, server, open)
      }}
    >
      {title}
    </Button>
  )
  return (
    <div className="flex flex-col gap-2 text-[13px]" aria-live="polite">
      {state?.kind === 'starting' && (
        <p className="flex items-center gap-2 text-secondary-ink">
          <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          Starting…
        </p>
      )}
      {state?.kind === 'waiting' && (
        <>
          <p className="text-ink">Finish signing in on the page that opened in your browser, then come back here. This updates on its own.</p>
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => void cancelSignIn(list, server)}>
            Cancel Sign-In
          </Button>
        </>
      )}
      {state?.kind === 'failed' && (
        <>
          <p className="text-danger">{state.message}</p>
          {button('Try Again')}
        </>
      )}
      {!state &&
        (list.checks.get(server.name)?.kind === 'passed' ? (
          <>
            <p className="text-secondary-ink">Signed in. The gateway keeps the sign-in, not this device.</p>
            {button('Sign In Again')}
          </>
        ) : (
          <>
            <p className="text-secondary-ink">{server.name} asks you to sign in with its provider. The gateway keeps the sign-in, not this device.</p>
            {button('Sign In')}
          </>
        ))}
    </div>
  )
}
