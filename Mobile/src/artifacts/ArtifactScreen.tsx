/**
 * An artifact over the whole screen, from its card: its name and when it was last updated at the top, and under
 * it the page. In the page's place it says what it is instead: being made, deleted, or stopped working. There's
 * no Space and no pinning here yet.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import { type ReactNode, useEffect, useRef } from 'react'
import { ActivityIndicator, Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { artifactFrameHTML, artifactFramePolicy, type ArtifactFrameMessage, artifactThemeCSS } from '@shared/artifactFrame'
import { type WidgetInit, widgetSandbox } from '@shared/widgetFrame'
import { useMinutes } from '@/components/useMinutes'
import { artifactEntries, type ArtifactPlace, askToFix, choose, putInBox } from '@/features/artifacts/artifactMenu'
import { useArtifactPage } from '@/features/artifacts/useArtifactPage'
import { type SwappedPage, usePageSwap } from '@/features/artifacts/usePageSwap'
import type { Artifact, ArtifactSite } from '@/model/artifacts/artifact'
import type { ArtifactPage } from '@/model/artifacts/ArtifactPage'
import type { ArtifactOwner } from '@/model/artifacts/shown'
import { artifactWords, barWords, pageWords } from '@/model/artifacts/words'
import { widgetMaxLength } from '@/model/chat/widgetIntent'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useLabs } from '@/model/settings/labs'
import { watch } from '@/model/watch/watch'
import { type FrameHandle, FrameView } from '../chat/FrameView'
import { Button, PlainButton } from '../Controls'
import { confirm, sayProblem } from '../kit/dialogs'
import { MoreMark } from '../kit/HeaderButton'
import { Menu } from '../kit/Menu'
import { openSheet, useBar } from '../kit/pages'
import { returnToChat } from '../navigation'
import { Symbol } from '../Symbol'
import { darkTheme, type Theme, useTheme } from '../theme'

/** `contact`: the chat or room it's opened from. `profile`: the Bot's whose it is. */
export function openArtifact(gateway: GatewayModel, contact: Contact, profile: string, id: string) {
  openSheet({ title: '', name: 'artifact', isFull: true, render: (close) => <ArtifactScreen gateway={gateway} contact={contact} profile={profile} id={id} close={close} /> })
}

const openLink = (url: string) => void Linking.openURL(url)

interface ScreenProps {
  gateway: GatewayModel
  contact: Contact
  profile: string
  id: string
  close: () => void
}

function ArtifactScreen({ gateway, contact: given, profile, id, close }: ScreenProps) {
  const theme = useTheme()
  const header = useHeaderHeight()
  useModel(gateway)
  const contact = gateway.contact(gateway.currentId(given.id)) ?? given
  const { owner, bot, page, name } = useArtifactPage(gateway, contact, profile, id, openLink)
  const { artifact, phase } = page
  const place: ArtifactPlace = { gateway, contact, owner }
  const isRunning = phase.kind === 'running'
  useTop({ place, page, name, artifact: phase.kind === 'gone' ? null : artifact, close })
  useEffect(() => watch('artifact.state', { now: phase.kind }), [phase.kind])
  const asked = page.siteAsked
  return (
    <View style={[styles.screen, { backgroundColor: theme.pane, paddingTop: header }]}>
      {isRunning && page.keptFrom !== null && (
        <View style={[styles.offline, { backgroundColor: theme.bubble }]} accessible accessibilityLiveRegion="polite">
          <Symbol name="wifi.slash" size={16} color={theme.ink} />
          <Text style={{ flex: 1, color: theme.ink, fontSize: 14, lineHeight: 19 }}>{pageWords.offline(page.keptFrom)}</Text>
        </View>
      )}
      {isRunning && artifact && asked && page.keptFrom === null && <SiteAsked name={name} owner={owner} site={asked} answer={(allowed) => choose(bot, artifact, { site: { host: asked.host, allowed } }, sayProblem)} />}
      <View style={styles.stage}>
        {isRunning && <Frames page={page} name={name} canSend={owner.isChats} />}
        {page.isBroken && artifact ? <Broken place={place} page={page} artifact={artifact} draft={(words) => draft(place, words)} /> : !isRunning && <Instead gateway={gateway} owner={owner} page={page} name={name} />}
      </View>
    </View>
  )
}

/** Puts `words` in the message box under this screen, for you to finish and send. */
function draft({ gateway, contact }: ArtifactPlace, words: string) {
  returnToChat(contact.id, contact.name)
  putInBox(gateway, contact, words)
}

// MARK: - Its top

function useTop({ place, page, name, artifact, close }: { place: ArtifactPlace; page: ArtifactPage; name: string; artifact: Artifact | null; close: () => void }) {
  const { artifactWakes } = useLabs()
  const askDelete = async (bot: ArtifactPage['bot']) => {
    if (!(await confirm({ title: pageWords.askDelete(name), message: artifactWords.deleteNote, action: artifactWords.delete, destructive: true }))) return
    bot.remove(page.id).then(close, (error: unknown) => sayProblem(`Couldn’t delete ${name}`, error))
  }
  const entries = artifact ? artifactEntries(place, artifact, artifactWakes, { draft: (words) => draft(place, words), askDelete: () => void askDelete(page.bot), failed: sayProblem }) : []
  useBar({
    title: name,
    headerTitle: () => <Title place={place} page={page} name={name} artifact={artifact} />,
    headerRight:
      entries.length === 0
        ? undefined
        : () => (
            <Menu entries={entries} label={`${name} ${artifactWords.options}`}>
              <MoreMark />
            </Menu>
          )
  })
}

/** The buttons either side of it, and the space round them. It's always as wide as what's left: one as wide as its words moved as they changed. */
const besideTitle = 2 * (16 + 44 + 12)

function Title({ place, page, name, artifact }: { place: ArtifactPlace; page: ArtifactPage; name: string; artifact: Artifact | null }) {
  useMinutes()
  const theme = useTheme()
  const { width } = useWindowDimensions()
  const { owner } = place
  const quiet = { color: theme.secondary, fontSize: 13 }
  // Something in it failed and the rest still shows. In the words' place, so the page stays where it is.
  const isHurt = artifact !== null && page.failure !== null && !page.failure.isBlank
  const canAsk = isHurt && !page.bot.isAskedToFix(artifact.id)
  return (
    <PlainButton
      disabled={!canAsk}
      onPress={() => artifact && askToFix(place, artifact, page.failure, (words) => draft(place, words))}
      accessibilityRole={canAsk ? 'button' : 'header'}
      accessibilityLabel={isHurt ? `${name}. ${artifactWords.somethingFailed}` : undefined}
      accessibilityHint={canAsk ? pageWords.askToFix(owner.name) : undefined}
      style={[styles.title, { width: width - besideTitle }]}
    >
      <Text numberOfLines={1} maxFontSizeMultiplier={1.12} style={{ color: theme.ink, fontSize: 17, fontWeight: '600' }}>
        {name}
      </Text>
      {isHurt ? (
        <View style={styles.hurt}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.12} style={[quiet, { flexShrink: 1 }]}>
            {artifactWords.somethingFailed}
          </Text>
          {canAsk && (
            <Text maxFontSizeMultiplier={1.12} style={{ color: theme.newLine, fontSize: 13, fontWeight: '600' }}>
              {artifactWords.fix}
            </Text>
          )}
        </View>
      ) : (
        artifact && (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.12} style={quiet}>
            {barWords(artifact, owner.isChats ? null : owner.name)}
          </Text>
        )
      )}
    </PlainButton>
  )
}

// MARK: - The page

interface Shown {
  key: string
  html: string
  sites: string[]
}

/** The page's ground reaches the screen's end, so its last words stay clear of the home indicator. */
const pageCSS = (theme: Theme, bottom: number) => `${artifactThemeCSS({ dark: theme === darkTheme, foreground: theme.ink, mutedForeground: theme.secondary, accent: theme.newLine, border: theme.border, card: theme.codeFill, fontSize: 16, background: theme.pane })}body{padding-bottom:${16 + bottom}px}`

function Frames({ page, name, canSend }: { page: ArtifactPage; name: string; canSend: boolean }) {
  const html = page.phase.kind === 'running' ? page.phase.html : ''
  const pages = usePageSwap<Shown>({ key: page.frameKey, html, sites: page.sites })
  return pages.map(({ page: shown, ...swap }) => <Frame key={shown.key} shown={shown} page={page} name={name} canSend={canSend} {...swap} />)
}

function Frame({ shown, page, name, canSend, isNewest, isVisible, ready }: Omit<SwappedPage<Shown>, 'page'> & { shown: Shown; page: ArtifactPage; name: string; canSend: boolean }) {
  const frame = useRef<FrameHandle>(null)
  const css = pageCSS(useTheme(), useSafeAreaInsets().bottom)
  const init: WidgetInit = { type: 'usualbot:init', html: shown.html, css, canSend, maxLength: widgetMaxLength }
  // The page starts once; a new look goes to it while it runs.
  useEffect(() => frame.current?.say({ type: 'theme', css }), [css])
  return (
    <FrameView
      ref={frame}
      html={artifactFrameHTML}
      policy={artifactFramePolicy(shown.sites)}
      sandbox={widgetSandbox}
      sites={shown.sites}
      init={init}
      begins={() => isNewest && page.begin((message) => frame.current?.say(message))}
      hear={(said) => {
        // The one before counts its questions from 1 too.
        if (!isNewest) return
        const message = said as ArtifactFrameMessage
        if (message.type === 'loaded' || message.type === 'failed') ready()
        page.receive(message)
      }}
      label={name}
      scrolls
      style={[StyleSheet.absoluteFill, !isVisible && styles.hidden]}
    />
  )
}

// MARK: - What's said over it, or in its place

/** The page works without the site until you answer. */
function SiteAsked({ name, owner, site, answer }: { name: string; owner: ArtifactOwner; site: ArtifactSite; answer: (allowed: boolean) => void }) {
  const theme = useTheme()
  return (
    <View style={[styles.asked, { backgroundColor: theme.floating, borderColor: theme.border }]}>
      <View style={styles.askedTop}>
        <View style={[styles.askedIcon, { backgroundColor: theme.needsYouFill }]}>
          <Symbol name="globe" size={20} color={theme.needsYouInk} />
        </View>
        <View style={styles.askedWords}>
          <Text accessibilityRole="header" style={{ color: theme.ink, fontSize: 17, lineHeight: 22, fontWeight: '600' }}>
            {pageWords.askSite(name, site.host)}
          </Text>
          <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{pageWords.siteNote(owner.name, site.why)}</Text>
        </View>
      </View>
      <View style={styles.answers}>
        <Button title={artifactWords.dontAllow} fills onPress={() => answer(false)} />
        <Button title={artifactWords.allow} prominent fills onPress={() => answer(true)} />
      </View>
    </View>
  )
}

function Broken({ place, page, artifact, draft }: { place: ArtifactPlace; page: ArtifactPage; artifact: Artifact; draft: (words: string) => void }) {
  const { name } = place.owner
  const isAsked = page.bot.isAskedToFix(artifact.id)
  return (
    <Note symbol="wrench.adjustable" title={pageWords.broken(artifact.name)} text={pageWords.brokenNote(name)}>
      <Button title={isAsked ? pageWords.askedToFix(name) : pageWords.askToFix(name)} prominent disabled={isAsked} onPress={() => askToFix(place, artifact, page.failure, draft)} />
      <Button title={artifactWords.tryAgain} onPress={() => page.retry()} />
    </Note>
  )
}

function Instead({ gateway, owner, page, name }: { gateway: GatewayModel; owner: ArtifactOwner; page: ArtifactPage; name: string }) {
  const { phase } = page
  const plugin = useModel(gateway.plugin)
  switch (phase.kind) {
    case 'loading':
      return <Note busy />
    case 'making':
      return <Note busy title={pageWords.making(owner.name)} text={artifactWords.makingNote} />
    case 'gone':
      return <Note symbol="trash" title={pageWords.gone(name)} />
    case 'offline':
      return <Note symbol="wifi.slash" text={artifactWords.offline} />
    case 'unsupported':
      return <Note symbol="exclamationmark.circle" text={plugin.isInstalled ? artifactWords.oldPlugin : artifactWords.noPlugin} />
    case 'newer':
      return <Note symbol="arrow.up.circle" title={pageWords.newer(name)} text={artifactWords.newerNote} />
    case 'failed':
      return (
        <Note symbol="exclamationmark.circle" title={pageWords.failed(name)} text={phase.reason}>
          <Button title={artifactWords.tryAgain} onPress={() => page.retry()} />
        </Note>
      )
    default:
      return null
  }
}

function Note({ symbol, busy = false, title, text, children }: { symbol?: string; busy?: boolean; title?: string; text?: string; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.note, { backgroundColor: theme.pane }]}>
      {busy ? <ActivityIndicator accessibilityLabel="Loading" /> : symbol && <Symbol name={symbol} size={28} color={theme.secondary} />}
      {title !== undefined && (
        <Text accessibilityRole="header" style={{ color: theme.ink, fontSize: 17, lineHeight: 22, fontWeight: '600', textAlign: 'center' }}>
          {title}
        </Text>
      )}
      {text !== undefined && <Text style={{ color: theme.secondary, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>{text}</Text>}
      {children !== undefined && <View style={styles.noteButtons}>{children}</View>}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  stage: { flex: 1 },
  hidden: { opacity: 0 },
  title: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hurt: { flexDirection: 'row', gap: 5 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  asked: { margin: 14, gap: 14, borderWidth: 1, borderRadius: 28, borderCurve: 'continuous', padding: 16 },
  askedTop: { flexDirection: 'row', gap: 12 },
  askedIcon: { width: 40, height: 40, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  askedWords: { flex: 1, gap: 4 },
  answers: { flexDirection: 'row', gap: 10 },
  note: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  noteButtons: { gap: 10, marginTop: 8, alignSelf: 'stretch', paddingHorizontal: 24 }
})
