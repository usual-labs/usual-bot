/** One app: where it runs, its switch, signing in on its provider's page, its tools from a connection test, and removing it. */
import { useEffect } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { cancelSignIn, signIn } from '@/model/apps/mcpSignIn'
import { isFromPlugin, type MCPServer, type MCPTool, usesSignIn } from '@/model/apps/mcpServer'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { checkToolSwitches, setTool, switchesTools, toolAllowed, toolEffectWords } from '@/model/apps/mcpTools'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { confirm } from '../kit/dialogs'
import { Fact } from '../kit/more'
import { Busy, Group, Note, PageScroll, Row, Toggle } from '../kit/rows'
import { useTheme } from '../theme'
import { openSignInPage } from './signInPage'

export function AppPage({ list: shared, name, agentName, close }: { list: MCPServerList; name: string; agentName: string; close: () => void }) {
  const list = useModel(shared)
  const server = list.server(name)
  const isThere = server !== null
  // Its tools straight away, unless it's off or already tested.
  useEffect(() => {
    void checkToolSwitches(shared)
    const now = shared.server(name)
    if (now?.enabled && !shared.checks.has(name)) void shared.test(now)
  }, [shared, name])
  if (!isThere) {
    return (
      <PageScroll>
        <Group>
          <Note>{list.phase === 'loading' ? 'Loading…' : 'This app is gone.'}</Note>
        </Group>
      </PageScroll>
    )
  }
  const check = list.checks.get(name)
  const isPlugin = isFromPlugin(server)
  const switches = switchesTools(list, server)
  const remove = async () => {
    if (!(await confirm({ title: `Remove “${name}”?`, message: `${agentName} loses its tools. A key or sign-in saved for it stays on the gateway.`, action: 'Remove', destructive: true }))) return
    const isRemoved = await list.remove(server)
    watch('app.removed', { ok: isRemoved })
    if (isRemoved) close()
  }
  const plugin = server.plugin && (switches ? `Comes with the ${server.plugin} plugin. Only its tools can be switched here.` : `Comes with the ${server.plugin} plugin, so it can’t be changed or removed here.`)
  return (
    <PageScroll>
      <Group footer={plugin}>
        <Fact label={server.url ? 'Address' : 'Program'} mono>
          {server.url ?? [server.command ?? '', ...server.args].join(' ')}
        </Fact>
        {!isPlugin && <Toggle label={`Available to ${agentName}`} isOn={server.enabled} onChange={(isOn) => void list.setEnabled(isOn, server)} />}
      </Group>
      {usesSignIn(server) && !isPlugin && <SignIn list={list} server={server} />}
      <Group title="Tools" footer={server.envNames.length > 0 ? `Keys saved on the gateway: ${server.envNames.join(', ')}` : undefined}>
        {check?.kind === 'running' && <Busy label="Connecting from the gateway…" />}
        {check?.kind === 'failed' && <Note tone="danger">{check.message}</Note>}
        {!check && <Note>{server.enabled ? 'Test the connection to see its tools.' : 'It’s off. Test the connection to see its tools.'}</Note>}
        {check?.kind === 'passed' && check.tools.length === 0 && <Note>It connected, but offers no tools.</Note>}
        {check?.kind === 'passed' &&
          check.tools.map((tool) =>
            switches ? (
              <Toggle key={tool.name} label={tool.name} detail={<ToolWords tool={tool} />} isOn={toolAllowed(server.toolFilter, tool.name)} onChange={(isOn) => void setTool(list, tool.name, isOn, server)} />
            ) : (
              <Row key={tool.name} label={tool.name} detail={<ToolWords tool={tool} />} />
            )
          )}
        <Row label="Test Connection" tone="accent" disabled={check?.kind === 'running'} onPress={() => void list.test(server)} />
      </Group>
      {(list.problem || !isPlugin) && (
        <Group>
          {list.problem && <Note tone="danger">{list.problem}</Note>}
          {!isPlugin && <Row label="Remove…" tone="danger" onPress={() => void remove()} />}
        </Group>
      )}
    </PageScroll>
  )
}

/** What its server says it does to things, and its description. */
function ToolWords({ tool }: { tool: MCPTool }) {
  const theme = useTheme()
  const effect = toolEffectWords(tool.effect)
  if (!effect && !tool.description) return null
  return (
    <View>
      {effect && <Text style={[styles.words, { color: theme.secondary, fontWeight: '500' }]}>{effect}</Text>}
      {tool.description && (
        <Text style={[styles.words, { color: theme.secondary }]} numberOfLines={3}>
          {tool.description}
        </Text>
      )}
    </View>
  )
}

function SignIn({ list, server }: { list: MCPServerList; server: MCPServer }) {
  const state = list.signIns.get(server.name)
  const start = () => {
    watch('app.sign_in')
    void signIn(list, server, openSignInPage(list.isDemo))
  }
  const isSignedIn = list.checks.get(server.name)?.kind === 'passed'
  return (
    <Group title="Sign-In">
      {state?.kind === 'starting' && <Busy label="Starting…" />}
      {state?.kind === 'waiting' && <Note tone="ink">Finish signing in on the page that opened, then come back here. This updates on its own.</Note>}
      {state?.kind === 'waiting' && <Row label="Cancel Sign-In" onPress={() => void cancelSignIn(list, server)} />}
      {state?.kind === 'failed' && <Note tone="danger">{state.message}</Note>}
      {state?.kind === 'failed' && <Row label="Try Again" tone="accent" onPress={start} />}
      {!state && <Note>{isSignedIn ? 'Signed in. The gateway keeps the sign-in, not this iPhone.' : `${server.name} asks you to sign in with its provider. The gateway keeps the sign-in, not this iPhone.`}</Note>}
      {!state && <Row label={isSignedIn ? 'Sign In Again' : 'Sign In'} tone="accent" onPress={start} />}
    </Group>
  )
}

const styles = StyleSheet.create({ words: { fontSize: 14, lineHeight: 19 } })
