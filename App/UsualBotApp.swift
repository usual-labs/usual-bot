import HermesKit
import SwiftUI
import UsualUI

#if os(iOS)
    import UIKit
#endif

@main
struct UsualBotApp: App {
    @State private var model: AppModel
    /// What the widgets show, and on the Mac the menu bar's count.
    @State private var glance: GlanceWatcher
    #if os(macOS)
        @NSApplicationDelegateAdaptor private var appDelegate: AppDelegate
    #else
        @UIApplicationDelegateAdaptor private var appDelegate: AppDelegate
    #endif
    #if os(macOS)
        @State private var presenter = BrowserSignInPresenter()
        @State private var quickPanel: QuickPanelController
        /// Keeps the quick panel and the app within reach after the window is closed.
        @State private var menuBarItem: MenuBarItem
        /// Covers the windows' sheets while the app is locked; the windows cover themselves.
        @State private var lockedSheets: LockedSheets
    #else
        /// The app's own Tailscale device, which gateway traffic takes while it's on.
        @State private var tailscale: BuiltInTailscale
        @State private var systemSignIn = WebAuthSignInPresenter()
        @State private var tailnetSignIn: TailnetSignInPresenter
        @State private var backgroundLink: BackgroundLink
        /// Covers the app while it's locked, and in the app switcher.
        @State private var lockCover: LockCover
        @Environment(\.scenePhase) private var scenePhase
    #endif
    @Environment(\.colorScheme) private var colorScheme

    init() {
        // Which nightly logged what follows: the system log outlives each update.
        let info = Bundle.main.infoDictionary
        Trace.first(
            "launch.start",
            "version=\(info?["CFBundleShortVersionString"] as? String ?? "?") build=\(info?["CFBundleVersion"] as? String ?? "?")"
        )
        Trace.watchNetwork()
        #if os(macOS)
            // Kept copies of dropped files live a week.
            DroppedFiles.sweepSoon()
        #endif
        #if os(iOS)
            let tailscale = BuiltInTailscale()
            _tailscale = State(initialValue: tailscale)
            _tailnetSignIn = State(initialValue: TailnetSignInPresenter(tailnet: tailscale.tailnet))
            let live: () -> AppModel = {
                // Before the first node: Go writes why it aborted the app only to the standard error.
                CrashReports.captureGoOutput()
                let model = AppModel(session: { try await tailscale.session() })
                model.hermesFinder = tailscale.finder()
                return model
            }
        #else
            let live: () -> AppModel = {
                let model = AppModel()
                model.hermesFinder = .thisMac()
                return model
            }
        #endif
        #if DEBUG
            // USUALBOT_DEMO=1 (or --demo) shows made-up agents instead of signing in, for screenshots and for
            // trying the app without a Hermes gateway.
            let demo =
                ProcessInfo.processInfo.environment["USUALBOT_DEMO"] == "1"
                || ProcessInfo.processInfo.arguments.contains("--demo")
                || ProcessInfo.processInfo.arguments.contains("--demo-long-chat")
                || ProcessInfo.processInfo.arguments.contains("--demo-first-run")
                // -demo-times opens every Mac chat with its times shown, as a two-finger swipe to
                // the left shows them (`TimeSwipe`), for screenshots.
                || ProcessInfo.processInfo.arguments.contains("-demo-times")
            let model =
                demo
                ? AppModel.demo(
                    longConversations: ProcessInfo.processInfo.arguments.contains("--demo-long-chat"),
                    // USUALBOT_DEMO_SHARE=1 (or --demo-share) puts what you share into the demo's
                    // chats. Without it the demo leaves the shared folder to the real sign-in.
                    share: ProcessInfo.processInfo.environment["USUALBOT_DEMO_SHARE"] == "1"
                        || ProcessInfo.processInfo.arguments.contains("--demo-share") ? .appGroup() : nil,
                    // --demo-first-run shows the Welcome screen; signing in from it enters the demo.
                    firstRun: ProcessInfo.processInfo.arguments.contains("--demo-first-run"))
                : live()
            // The demo leaves the widgets to the real sign-in unless asked: USUALBOT_DEMO_WIDGETS=1
            // (or --demo-widgets) shows its Bots there, until the real app writes again.
            let glanceStore =
                !demo || ProcessInfo.processInfo.environment["USUALBOT_DEMO_WIDGETS"] == "1"
                    || ProcessInfo.processInfo.arguments.contains("--demo-widgets") ? GlanceStore.appGroup() : nil
            // --demo-locked starts the demo behind Settings › Privacy's lock, for screenshots.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-locked") { model.lock.lockForDemo() }
            // --demo-youre-in opens on "You're in", as after a gateway's first sign-in (--demo-first-run
            // shows it after Connect).
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-youre-in") { model.showDemoYoureIn() }
            // --demo-tailnet opens the connect screen with made-up Hermes machines to pick from.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-tailnet") { model.showDemoFindHermes() }
            // --demo-update offers a made-up newer build; --demo-updated shows the tip after an update.
            let newer = ProcessInfo.processInfo.arguments.contains("--demo-update")
            let updated = ProcessInfo.processInfo.arguments.contains("--demo-updated")
            if demo, newer || updated { model.showDemoUpdate(newer: newer, updated: updated) }
            // --demo-home opens on the Home gateway, whose main Bot is Hermes. Switching calls
            // `checkup.showDemo()`, so Needs You's stills arguments follow it.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-home") { model.showDemoHome() }
            // --demo-needs-none, -one or -several: what the Mac sidebar's Needs You lists.
            for needs in [GatewayCheckup.DemoNeeds.none, .one, .several]
            where demo && ProcessInfo.processInfo.arguments.contains("--demo-needs-\(needs.rawValue)") {
                model.showDemoNeeds(needs)
            }
            // --demo-plugin=missing|missing-one|missing-five|main|broken|restart|update|healthy
            if demo,
                let raw = ProcessInfo.processInfo.arguments.first(where: { $0.hasPrefix("--demo-plugin=") })?
                    .dropFirst("--demo-plugin=".count),
                let state = GatewayCheckup.DemoPlugin(rawValue: String(raw))
            {
                model.showDemoPlugin(state)
            }
            // --demo-limit-used-up: the demo's Claude limit is used up, for the limit notice's used-up look.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-limit-used-up") { model.showDemoLimitUsedUp() }
            // --demo-quotes leaves two quotes waiting in the open chat's message box, for screenshots
            // of the box: getting them there through a message's menu needs the pointer.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-quotes") {
                let chat = UserDefaults.standard.string(forKey: AppModel.selectedContactKey) ?? "forge"
                model.drafts[quotes: chat] = [
                    DraftQuote(
                        author: "Forge", excerpt: "The migration adds a column and backfills it in batches of 500.",
                        mention: nil, lines: ["The migration adds a column and backfills it in batches of 500."],
                        note: ""),
                    DraftQuote(
                        author: "Forge", excerpt: "It needs about four minutes of write lock on the orders table.",
                        mention: nil, lines: ["It needs about four minutes of write lock on the orders table."],
                        note: "Can we do this at night?"),
                ]
            }
            // --demo-link-down and --demo-no-network show the demo as a bad network would.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-link-down") {
                model.showDemoLinkDown(hasNetwork: true)
            } else if demo, ProcessInfo.processInfo.arguments.contains("--demo-no-network") {
                model.showDemoLinkDown(hasNetwork: false)
            }
            // Stills of Settings › Voice: all the same, twelve Bots, Ledger refused, a write held.
            if demo {
                let args = ProcessInfo.processInfo.arguments
                if args.contains("--demo-voice-same") || args.contains("--demo-voice-twelve")
                    || args.contains("--demo-voice-fail") || args.contains("--demo-voice-hold")
                    || args.contains("--demo-voice-confirm")
                {
                    model.showDemoVoiceStills(
                        twelve: args.contains("--demo-voice-twelve") || args.contains("--demo-voice-fail")
                            || args.contains("--demo-voice-hold"),
                        refuseLedger: args.contains("--demo-voice-fail"),
                        holdAtFour: args.contains("--demo-voice-hold"),
                        allSame: args.contains("--demo-voice-same"))
                    if args.contains("--demo-voice-confirm") { model.demoVoiceConfirmOnOpen = true }
                }
            }
        #else
            let model = live()
            let glanceStore = GlanceStore.appGroup()
        #endif
        _model = State(initialValue: model)
        #if DEBUG
            // --demo-crash-report puts one made-up report in a demo-only folder and shows the card.
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-crash-report") {
                let folder = FileManager.default.temporaryDirectory.appending(
                    path: "UsualBot Demo Crash Reports", directoryHint: .isDirectory)
                try? FileManager.default.removeItem(at: folder)
                CrashReports.useDemoFolder(folder)
            }
        #endif
        // Settings › Diagnostics: records from here if it was left on.
        DiagnosticsUI.start(model: model)
        #if DEBUG
            if demo, ProcessInfo.processInfo.arguments.contains("--demo-crash-report") {
                var parts = DateComponents()
                parts.calendar = Calendar(identifier: .gregorian)
                parts.timeZone = .current
                parts.year = 2026
                parts.month = 12
                parts.day = 24
                parts.hour = 10
                parts.minute = 41
                CrashReports.plantDemoReport(at: parts.date ?? Date())
            }
        #endif
        QuickActions.model = model
        // On a Mac, a chat on screen while you're away isn't read (`UserIdle`).
        model.watchAway()
        // What the gateway and Notification Center are told of the chat on screen waits for the
        // window's next frame.
        model.afterFrame = { FrameMark.afterCommit($0) }
        let glance = GlanceWatcher(model: model, store: glanceStore)
        _glance = State(initialValue: glance)
        #if os(iOS)
            let suggestionPictures = SuggestionPictures()
            model.messageSent = { [weak model] contact, conversation in
                // After the send's own work: a picture that changed takes a few milliseconds to draw.
                Task { @MainActor in
                    guard let model else { return }
                    // Theme first, else the phone, as a notification's picture (`SystemPictureAppearance`).
                    let picture = suggestionPictures.png(
                        for: contact, in: model, dark: SystemPictureAppearance.isDark)
                    ShareSuggestions.donate(contact, conversation: conversation, picture: picture)
                    glance.writePictureAppearance()
                }
            }
        #endif
        model.shareSuggestionsForgotten = { ShareSuggestions.forget(gateway: $0) }
        #if os(macOS)
            #if DEBUG
                ScrollBench.startIfAsked()
                SwitchBench.startIfAsked(model: model)
                PanelBench.startIfAsked(model: model)
                LookBench.startIfAsked(model: model)
                ReplyBench.startIfAsked(model: model)
                ZoomBench.startIfAsked(model: model)
                DiagnosticsLook.startIfAsked(model: model)
            #endif
            #if DEBUG
                // The demo has no screen to take from: a made-up window and selection stand in.
                let grabber: any ScreenGrabber = demo ? DemoScreenGrabber() : MacScreenGrabber()
            #else
                let grabber: any ScreenGrabber = MacScreenGrabber()
            #endif
            let quickPanel = QuickPanelController(model: model, grabber: grabber)
            _quickPanel = State(initialValue: quickPanel)
            let menuBarItem = MenuBarItem(controller: quickPanel, model: model)
            _menuBarItem = State(initialValue: menuBarItem)
            glance.changed = { menuBarItem.show($0) }
            AgentNotifications.shared.watch(model, showApp: { quickPanel.showMainWindow() })
            ShortcutHost.shared = ShortcutHost(model: model, showApp: { quickPanel.showMainWindow() })
            // What you shared couldn't be sent as it was: it waits in the window.
            model.sharedNeedsYou = { quickPanel.showMainWindow() }
            // The share extension left something to send; the app sends it without coming forward.
            ShareSignal.observe { model.lookForSharedItems() }
            // The window has no title bar for tabs to sit under; this also removes the tab menu items.
            NSWindow.allowsAutomaticWindowTabbing = false
            // Drafts are written twice a second as you type; quitting writes the rest.
            NotificationCenter.default.addObserver(
                forName: NSApplication.willTerminateNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    model.drafts.save()
                    Diagnostics.askedToTerminate()
                }
                Trace.verbose("app.quit")
                Diagnostics.flush(wait: true)
                CrashReports.quit()
            }
            PowerTrace.start()
            ActivationTrace.start()
            // Back from another app, where you may have shared something to a Bot.
            NotificationCenter.default.addObserver(
                forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    model.lookForSharedItems()
                    Task { await AgentNotifications.shared.lookForNews() }
                    Task { await model.refreshPluginHealthIfDue() }
                    // Settings › Privacy's lock: away long enough, it asks to unlock.
                    model.lock.cameBack()
                    Task { await model.lock.askIfDue() }
                }
            }
            // Siri's Bot names, for while you're in another app.
            NotificationCenter.default.addObserver(
                forName: NSApplication.didResignActiveNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    QuickActions.refresh()
                    Diagnostics.flush()
                    // The ⌥Space panel doesn't make the app active; using it counts as being here.
                    if !quickPanel.isVisible { model.lock.wentAway() }
                }
            }
            // Left in front and walked away from, the Mac counts as away once its screen sleeps.
            NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated { model.lock.wentAway() }
            }
            NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    // Behind another app too: a window left in view still shows its chats.
                    guard NSApp.isActive else { return model.lock.refresh() }
                    model.lock.cameBack()
                    Task { await model.lock.askIfDue() }
                }
            }
            _lockedSheets = State(initialValue: LockedSheets(lock: model.lock))
        #else
            AgentNotifications.shared.watch(model, showApp: {})
            let backgroundLink = BackgroundLink(
                model: model,
                suspend: {
                    tailscale.suspend()
                    // Nothing updates the widgets from here on.
                    glance.flush()
                })
            _backgroundLink = State(initialValue: backgroundLink)
            _lockCover = State(initialValue: LockCover(lock: model.lock))
            PushRegistration.woken = { await backgroundLink.woken(by: $0) }
            PushRegistration.phoneWoken = { wake in
                // Launched just for this, the model still thinks it's on screen, which location needs.
                if UIApplication.shared.applicationState == .background { model.setForeground(false) }
                return await model.phoneWoken(wake)
            }
            ShortcutHost.shared = ShortcutHost(model: model, hold: { try await backgroundLink.shortcut($0) })
            AgentNotifications.shared.whileAnswering = { await backgroundLink.whileAnswering($0) }
            NotificationCenter.default.addObserver(
                forName: UIApplication.willTerminateNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    Diagnostics.askedToTerminate()
                    CrashReports.quit()
                }
            }
            NotificationCenter.default.addObserver(
                forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
            ) { _ in
                MainActor.assumeIsolated { Diagnostics.memoryWarning() }
            }
        #endif
        #if DEBUG
            // --demo-notifications (or USUALBOT_DEMO_NOTIFICATIONS=1) posts the demo's approval,
            // question and message as notifications, to answer from there.
            if demo,
                ProcessInfo.processInfo.arguments.contains("--demo-notifications")
                    || ProcessInfo.processInfo.environment["USUALBOT_DEMO_NOTIFICATIONS"] == "1"
            {
                Task { await AgentNotifications.shared.showDemoNotifications() }
            }
        #endif
    }

    var body: some Scene {
        WindowGroup(id: "main") {
            rootView
                .onChange(of: colorScheme, initial: true) { glance.writePictureAppearance() }
                .task {
                    await model.restore()
                    QuickActions.refresh()
                }
                .task { PushRegistration.start(model.relay) }
                .task { await model.update.watch() }
                // A network back, or a move to another one, tries the gateway at once.
                .task { model.watchNetwork() }
                .onOpenURL { model.open($0) }
                // Asked once you're in, not from the background, where iOS can't show the question.
                .onChange(of: model.session, initial: true) { _, session in
                    if case .signedIn = session { Task { await AgentNotifications.shared.askForPermission() } }
                }
                #if os(macOS)
                    .providesMainWindow(to: quickPanel)
                    // A `usualbot://new` link: the Mac's way to write to anyone is the ⌥Space panel.
                    .onChange(of: model.requestedNewMessage) { _, asked in
                        guard asked else { return }
                        model.requestedNewMessage = false
                        quickPanel.show()
                    }
                    // A link opens its chat in this window, not a new one.
                    .handlesExternalEvents(preferring: ["*"], allowing: ["*"])
                #else
                    // The share extension can't use the built-in Tailscale, so it hands shares to the app.
                    .onChange(of: tailscale.isOn, initial: true) { _, on in model.reachesGatewayOnlyInApp = on }
                    // iOS suspends a backgrounded app's sockets; reconnect on return instead.
                    .onChange(of: scenePhase) { _, phase in
                        backgroundLink.sceneChanged(to: phase)
                        Trace.verbose(
                            "app.phase",
                            "phase=\(phase == .active ? "active" : phase == .inactive ? "inactive" : "background")")
                        if phase != .active { Diagnostics.flush() }
                        // Back from another app, where you may have shared something to a Bot.
                        if phase == .active {
                            model.lookForSharedItems()
                            Task { await AgentNotifications.shared.lookForNews() }
                            Task { await model.refreshPluginHealthIfDue() }
                            // What Bots asked of this phone while it was away (Phone access).
                            Task { await model.answerPhone() }
                        } else if phase == .background {
                            // The app icon's quick actions, for when you next press it.
                            QuickActions.refresh()
                        }
                    }
                #endif
        }
        #if os(iOS)
            .backgroundTask(.appRefresh(BackgroundLink.checkInID)) { await backgroundLink.checkIn() }
        #endif
        #if os(macOS)
            // No title bar: the panes reach the top of the window, which drags by its background.
            .windowStyle(.hiddenTitleBar)
            .handlesExternalEvents(matching: ["*"])
            .windowBackgroundDragBehavior(.enabled)
            .defaultSize(width: 1100, height: 720)
            .commands { UsualBotCommands(model: model) }
        #endif

        #if os(macOS)
            // A chat or room in a window of its own: Open in New Window, or ⌘-double-click its row.
            // Keyed by gateway and chat, so macOS reopens it after a relaunch.
            WindowGroup("Chat", id: ChatWindowID.scene, for: ChatWindowID.self) { $id in
                if let id {
                    ChatWindow(model: model, id: id) { quickPanel.showMainWindow() }
                        .diagnosticsName("chat_window")
                        .providesMainWindow(to: quickPanel)
                        .reportsProblems(model: model)
                        .coveredWhileLocked(model.lock)
                }
            }
            .windowStyle(.hiddenTitleBar)
            .windowBackgroundDragBehavior(.enabled)
            .defaultSize(width: 620, height: 760)
            // Links open in the main window, never here.
            .handlesExternalEvents(matching: [])
            // Opened only for a chat: File › New would show an empty window.
            .commandsRemoved()

            // An agent's computer, live, from its profile's Computer button.
            WindowGroup("Computer", id: "bot-screen", for: String.self) { $contactID in
                if let contactID {
                    BotScreenWindow(model: model, contactID: contactID).coveredWhileLocked(model.lock)
                        .diagnosticsName("computer")
                }
            }
            .defaultSize(width: 1000, height: 680)
            // Opened only from a chat, for its agent: File › New would show an empty window.
            .commandsRemoved()

            // An agent's browser, live, from the chat's Browser button.
            WindowGroup("Browser", id: "bot-browser", for: String.self) { $contactID in
                if let contactID {
                    BotBrowserWindow(model: model, contactID: contactID).coveredWhileLocked(model.lock)
                        .diagnosticsName("browser")
                }
            }
            // 1440 wide pages show at full size, with room for the bar above them.
            .defaultSize(width: 1440, height: 880)
            .commandsRemoved()

            // Every Bot's routines, from the sidebar's Routines button and Go › Routines.
            Window("Routines", id: RoutinesWindow.id) {
                RoutinesWindow(model: model).coveredWhileLocked(model.lock).diagnosticsName("routines")
            }
            .defaultSize(width: 920, height: 640)
            .commandsRemoved()

            // Help › Report a Problem, the menu bar item, About, and an error's Report link.
            Window("Report a Problem", id: ProblemReportWindow.id) {
                ProblemReportWindow(model: model).coveredWhileLocked(model.lock).diagnosticsName("report")
            }
            .defaultSize(width: 560, height: 720)
            .commandsRemoved()

            // Usual Bot › Add iPhone…: the gateway as a code for the iPhone, and whether it can connect.
            Window("Add iPhone", id: AddPhoneWindow.id) {
                AddPhoneWindow(model: model).coveredWhileLocked(model.lock).diagnosticsName("add_iphone")
            }
            .windowResizability(.contentSize)
            .commandsRemoved()

            Settings {
                SettingsView(model: model, desktopControls: AnyView(DesktopSettings(controller: quickPanel)))
                    .coveredWhileLocked(model.lock)
            }
            // Its own "Settings…" item: Usual Bot › Settings in `UsualBotCommands` is the one.
            .commandsRemoved()
        #endif
    }

    #if os(macOS)
        private var rootView: some View {
            RootView(model: model, presenter: presenter)
                .environment(\.quickMessageShortcut, quickPanel.keyboardShortcut.label)
                .saysMacHasMoved()
                .coveredWhileLocked(model.lock)
        }
    #else
        private var rootView: some View {
            RootView(model: model, presenter: signInPresenter) {
                TailscaleConnectOption(tailscale: tailscale)
            } gatewayMenu: {
                TailscaleMenu(tailscale: tailscale, reconnect: model.reconnect)
            }
        }

        /// The system sheet can't reach a tailnet, so sign-in goes through the built-in device
        /// while it's on.
        private var signInPresenter: any SignInPresenter {
            tailscale.isOn ? tailnetSignIn : systemSignIn
        }
    #endif
}
