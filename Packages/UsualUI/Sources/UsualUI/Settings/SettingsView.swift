import HermesKit
import SwiftUI

/// Preferences for this device, and Settings › Gateway: what works on the gateway and what's
/// worth doing there.
public struct SettingsView: View {
    private enum Page: String, CaseIterable, Identifiable {
        case general, notifications, voice, privacy, gateway, usage
        var id: Self { self }
        var title: LocalizedStringKey {
            switch self {
            case .general: "General"
            case .notifications: "Notifications"
            case .voice: "Voice"
            case .privacy: "Privacy"
            case .gateway: "Gateway"
            case .usage: "Usage"
            }
        }
        var icon: String {
            switch self {
            case .general: "gearshape"
            case .notifications: "bell"
            case .voice: "waveform"
            case .privacy: "lock"
            case .gateway: "server.rack"
            case .usage: "chart.bar"
            }
        }
    }

    private let model: AppModel
    private let desktopControls: AnyView?
    /// The app's own connection settings, such as iPhone's built-in Tailscale.
    private let connectionControls: AnyView?
    #if os(macOS)
        @State private var page = Page.general
    #else
        @State private var phonePath: [Page] = []
    #endif
    /// Messaging apps' sheet and questions: the Mac shows its sections in this form.
    @State private var messagingDialogs = MessagingDialogs()
    @Environment(\.dismiss) private var dismiss

    public init(model: AppModel, desktopControls: AnyView? = nil, connectionControls: AnyView? = nil) {
        self.model = model
        self.desktopControls = desktopControls
        self.connectionControls = connectionControls
    }

    public var body: some View {
        #if os(macOS)
            // The system's Settings window: a tab for each page, each a grouped form.
            TabView(selection: $page) {
                ForEach(Page.allCases) { page in
                    Tab(value: page) {
                        content(page)
                    } label: {
                        Label(page.title, systemImage: page.icon)
                    }
                    // Something's worth doing on the gateway.
                    .badge(page == .gateway ? model.worthDoingCount : 0)
                }
            }
            // Check Hermes… in the app menu.
            .onChange(of: model.requestedCheckup, initial: true) { _, requested in
                guard requested else { return }
                page = .gateway
                model.requestedCheckup = false
            }
            #if DEBUG
                .onAppear {
                    if ProcessInfo.processInfo.environment["USUALBOT_OPEN_SETTINGS"] == "voice" { page = .voice }
                }
            #endif
            .frame(width: 640, height: 560)
            // The app's ink, as in the main window, not the system's blue; switches take the
            // system's own colour (`SystemSwitchStyle`).
            .tint(Theme.ink)
            .toggleStyle(.systemSwitch)
            .labeledContentStyle(SettingsRowStyle())
            .asksHermes(model: model)
            .appPreferences(zooms: false)
            .reportsProblems(model: model)
            .diagnosticsName("settings")
        #else
            // Grok's phone settings: a close button at the top left, the account (here, the
            // gateway) on top, then plain rows.
            NavigationStack(path: $phonePath) {
                List {
                    Section {
                        gatewayRows
                        // Grok keeps usage with the account; here the gateway is the account.
                        NavigationLink(value: Page.usage) {
                            // The gateway card's columns, so the symbol sits under its circle and
                            // the title under its name.
                            HStack(spacing: Self.symbolSpacing) {
                                Image(systemName: Page.usage.icon)
                                    .font(.system(size: 18))
                                    .frame(width: Self.symbolWidth)
                                    .accessibilityHidden(true)
                                Text("Usage")
                            }
                            .foregroundStyle(Theme.ink)
                        }
                    }
                    Section {
                        ForEach([Page.general, .notifications, .voice, .privacy]) { page in
                            NavigationLink(value: page) { Text(page.title).foregroundStyle(Theme.ink) }
                        }
                    }
                    about
                }
                .navigationTitle("Settings")
                .navigationBarTitleDisplayMode(.inline)
                .navigationDestination(for: Page.self) { page in
                    content(page).navigationTitle(page.title)
                }
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button(role: .close) { dismiss() }
                    }
                }
            }
            .tint(Theme.ink)
            .toggleStyle(.systemSwitch)
            // Over Settings, which is itself a sheet, and closes once a message is sent, so its
            // chat shows.
            .asksHermes(model: model) { dismiss() }
            // Bring Over, from Settings › Gateway, closes Settings onto the chat it opens.
            .environment(\.closeSettings, { dismiss() })
            .appPreferences()
            // Over Settings, which is itself a sheet.
            .reportsProblems(model: model)
            #if DEBUG
                .onAppear {
                    if ProcessInfo.processInfo.environment["USUALBOT_OPEN_SETTINGS"] == "voice" {
                        phonePath = [.voice]
                    }
                }
            #endif
        #endif
    }

    #if os(iOS)
        private static let symbolWidth: CGFloat = 44
        private static let symbolSpacing: CGFloat = 14

        /// Each gateway: the one in use opens Gateway, another switches to it. Then Add Gateway.
        @ViewBuilder private var gatewayRows: some View {
            if model.gateways.isEmpty || !model.isSignedIn {
                NavigationLink(value: Page.gateway) {
                    gatewayCard(
                        name: String(localized: "Not connected"), status: connectionStatus, dot: model.link.dotColor)
                }
            } else {
                ForEach(model.gateways) { gateway in
                    if gateway.id == model.activeGateway?.id {
                        NavigationLink(value: Page.gateway) {
                            gatewayCard(
                                name: gateway.displayName, status: connectionStatus, dot: model.link.dotColor,
                                isChecked: model.gateways.count > 1, worthDoing: model.worthDoingCount)
                        }
                    } else {
                        Button {
                            model.switchTo(gateway.id)
                        } label: {
                            gatewayCard(
                                name: gateway.displayName,
                                status: model.gatewaysWithNews.contains(gateway.id)
                                    ? String(localized: "New notifications") : String(localized: "Tap to switch"),
                                dot: Theme.secondaryInk, hasNews: model.gatewaysWithNews.contains(gateway.id))
                        }
                        .accessibilityHint(Text("Switches to this gateway"))
                    }
                }
                Button {
                    dismiss()
                    model.addGateway()
                } label: {
                    HStack(spacing: Self.symbolSpacing) {
                        Image(systemName: "plus")
                            .font(.system(size: 18))
                            .frame(width: Self.symbolWidth)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Add Gateway")
                            if !model.canAddGateway {
                                Text("Two gateways at most.")
                                    .scaledFont(size: 14)
                                    .foregroundStyle(Theme.secondaryInk)
                            }
                        }
                    }
                    .foregroundStyle(model.canAddGateway ? Theme.ink : Theme.secondaryInk)
                }
                .disabled(!model.canAddGateway)
            }
        }

        /// A gateway, and whether it's reachable.
        private func gatewayCard(
            name: String, status: String, dot: Color, isChecked: Bool = false, hasNews: Bool = false,
            worthDoing: Int = 0
        ) -> some View {
            HStack(spacing: Self.symbolSpacing) {
                Image(systemName: "server.rack")
                    .font(.system(size: 18))
                    .foregroundStyle(Theme.ink)
                    .frame(width: Self.symbolWidth, height: Self.symbolWidth)
                    .background(Theme.selection, in: Circle())
                    .overlay(alignment: .bottomTrailing) {
                        Circle()
                            .fill(dot)
                            .frame(width: 11, height: 11)
                            .overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
                    }
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .scaledFont(size: 17, weight: .medium)
                        .foregroundStyle(Theme.ink)
                        .lineLimit(1, accessibility: 3)
                    Text(status)
                        .scaledFont(size: 14)
                        .foregroundStyle(Theme.secondaryInk)
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
                if hasNews { NewsDot() }
                if worthDoing > 0 { WorthDoingMark(count: worthDoing) }
                if isChecked {
                    Image(systemName: "checkmark")
                        .foregroundStyle(Theme.ink)
                        .accessibilityLabel(Text("In use"))
                } else if hasNews {
                    // Room for the row in use's checkmark and chevron, so the two rows' dots line up.
                    Image(systemName: "checkmark").hidden()
                    Image(systemName: "chevron.right")
                        .font(.system(size: 11, weight: .semibold))
                        .hidden()
                }
            }
            .padding(.vertical, 4)
        }
    #endif

    @ViewBuilder private func content(_ page: Page) -> some View {
        if page == .usage {
            // Its own form: a Bot's numbers open inside it.
            UsageSettings(model: model)
        } else {
            form(page)
        }
    }

    private func form(_ page: Page) -> some View {
        Form {
            switch page {
            case .general:
                GeneralSettings()
                if model.isSignedIn {
                    HiddenBotsSection(model: model)
                    PauseAllSection(model: model)
                }
                BrowserSettings()
                LabsSection()
                DiagnosticsSection()
                if let desktopControls { desktopControls }
                #if os(macOS)
                    about
                #endif
            case .notifications:
                NotificationSettings(
                    push: model.push,
                    bots: model.contacts.filter { $0.kind == .agent }.sorted {
                        $0.name.localizedStandardCompare($1.name) == .orderedAscending
                    },
                    isSignedIn: model.isSignedIn, isOffHere: model.activeGateway?.notifies == false,
                    needsUpdate: model.pushPluginNeedsUpdate)
            case .voice:
                VoiceSettings(model: model)
            case .privacy:
                PrivacySettings(lock: model.lock)
                // iPhone only: the Mac answers no Bot's phone tools.
                if model.phone.isAvailable, model.isSignedIn {
                    PhoneAccessSettings(phone: model.phone, bots: model.contacts + model.hiddenBots)
                }
            case .gateway:
                GatewaySettings(model: model, connectionControls: connectionControls)
            case .usage:
                EmptyView()
            }
        }
        .formStyle(.grouped)
        .thinScroller()
        .messagingDialogs(messagingDialogs, model: model)
    }

    private var connectionStatus: String { GatewaySettings.status(of: model) }

    private var about: some View {
        Section("About Usual Bot") {
            LabeledContent("Version", value: version)
            if let newest = model.update.newest {
                Link(
                    newest.version.isEmpty || newest.isSameVersion
                        ? String(localized: "Update")
                        : String(localized: "Update to \(newest.version)"),
                    destination: newest.testFlight
                )
                .foregroundStyle(Theme.ink)
            }
            Link(
                "User Guide",
                destination: URL(string: "https://github.com/usual-labs/usual-bot/blob/main/docs/guides/user-guide.md")!
            )
            .foregroundStyle(Theme.ink)
            Link("Source Code", destination: URL(string: "https://github.com/usual-labs/usual-bot")!)
                .foregroundStyle(Theme.ink)
            Link("Licenses and Credits", destination: URL(string: "https://github.com/usual-labs/usual-bot#license")!)
                .foregroundStyle(Theme.ink)
            ReportProblemButton()
            Text("Not made by, affiliated with or endorsed by Nous Research.")
                .font(.footnote).foregroundStyle(.secondary)
        }
    }

    /// The version only: every upload has its own, and the build number, the upload time, is in a
    /// problem report and the launch log.
    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—"
    }
}

private struct GeneralSettings: View {
    @AppStorage(AppPreferences.appearanceKey) private var appearance = "system"
    @AppStorage(AppPreferences.textSizeKey) private var textSize = 0
    @AppStorage(AppPreferences.showRoutineResultsKey) private var showsRoutineResults = true
    @AppStorage(AppPreferences.xPostCardsKey) private var showsXPosts = true
    #if os(macOS)
        @AppStorage(AppPreferences.commandReturnKey) private var commandReturn = false
        @AppStorage(Zoom.key) private var zoom = Zoom.initialLevel(
            chatTextSize: UserDefaults.standard.integer(forKey: AppPreferences.textSizeKey))
    #endif

    var body: some View {
        Section {
            ViewChoice()
        } header: {
            Text("View")
        }
        Section {
            Picker("Theme", selection: $appearance) {
                Text("Follow System").tag("system")
                Text("Light").tag("light")
                Text("Dark").tag("dark")
            }
            .clickable()
            #if os(macOS)
                // Through `Zoom.set`, as ⌘+ and ⌘−: the rows out of sight catch up after it.
                Picker(selection: Binding(get: { zoom }, set: { Zoom.set(&zoom, to: $0) })) {
                    ForEach(Zoom.levels.indices, id: \.self) { level in
                        Text(verbatim: Zoom.percent(level)).tag(level)
                    }
                } label: {
                    Text("Zoom")
                    Text("⌘+ and ⌘− zoom too. ⌘0 goes back to 100%.")
                }
                .clickable()
            #else
                Picker("Chat text size", selection: $textSize) {
                    Text("Small").tag(-2)
                    Text("Default").tag(0)
                    Text("Large").tag(3)
                    Text("Extra Large").tag(6)
                }
                .clickable()
                VStack(alignment: .leading, spacing: 8) {
                    Text("Preview").font(.caption).foregroundStyle(.secondary)
                    MarkdownView(
                        "Here's a reply with **bold text**, a [link](https://github.com/usual-labs/usual-bot), and `code`."
                    )
                }
                .padding(.vertical, 8)
            #endif
        } header: {
            Text("Appearance")
        }
        // A line under each control, rather than one footer for all of them.
        Section {
            Toggle(isOn: $showsRoutineResults) {
                Text("Show routine results in full")
                #if os(macOS)
                    Text("Otherwise each is one line you click to read.")
                #else
                    Text("Otherwise each is one line you tap to read.")
                #endif
            }
            .toggleStyle(.systemSwitch)
            Toggle(isOn: $showsXPosts) {
                Text("Show posts from X")
                #if os(macOS)
                    Text("A link to a post on X shows the post. This Mac asks X for it, so X sees your address.")
                #else
                    Text("A link to a post on X shows the post. This iPhone asks X for it, so X sees your address.")
                #endif
            }
            .toggleStyle(.systemSwitch)
            #if os(macOS)
                Picker(selection: $commandReturn) {
                    Text("Return").tag(false)
                    Text("⌘Return").tag(true)
                } label: {
                    Text("Send messages with")
                    Text("⇧Return adds a line. Quick Message sends with Return; ⌘Return opens the chat.")
                }
                .clickable()
            #endif
        } header: {
            Text("Chat")
        }
    }
}
