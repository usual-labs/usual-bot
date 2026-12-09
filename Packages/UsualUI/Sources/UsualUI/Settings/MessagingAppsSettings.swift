import HermesKit
import SwiftUI

/// Settings › Gateway › Messaging apps: the apps Hermes answers on, who waits for your OK there
/// and who's allowed. Telegram and WhatsApp connect here with Hermes's own steps; the others are
/// set up by the main Bot in its chat, and catalog apps (Hermes 1.0) install here first. Offline,
/// it's read-only. Sections, for the Mac's Gateway form to show in its place; iPhone pushes them in
/// a form of their own (`MessagingAppsPage`).
struct MessagingAppsSections: View {
    let model: AppModel
    /// The Mac's way back to Gateway: its settings pane has no navigation stack.
    var back: (() -> Void)?

    @State private var connecting: MessagingSetup.Platform?
    @State private var removing: PairedUser?
    @State private var installing: MessagingCatalogApp?
    /// Loaded since the page opened or the link came back.
    @State private var loaded = false

    private var apps: MessagingApps { model.messaging }
    private var online: Bool { model.isOnline }
    private var isUnencrypted: Bool {
        if case .signedIn(let gateway) = model.session { return gateway.isUnencrypted }
        return true
    }

    var body: some View {
        Group {
            #if os(macOS)
                if let back {
                    Section {
                        Button("Gateway", systemImage: "chevron.left", action: back)
                            .buttonStyle(.clickable(.borderless))
                    }
                }
            #endif
            if !online {
                Section {
                    Text("You're offline. Changes wait until Hermes is back.").foregroundStyle(Theme.secondaryInk)
                }
            }
            if let problem = apps.problem {
                Section { Text(problem).foregroundStyle(Theme.secondaryInk) }
            }
            switch apps.phase {
            case .loading:
                Section {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        if online {
                            Text("Loading…").foregroundStyle(Theme.secondaryInk)
                        } else {
                            Text("Shows when Hermes is back.").foregroundStyle(Theme.secondaryInk)
                        }
                    }
                }
            case .unsupported:
                Section {
                    Text("This Hermes can't list its messaging apps. Update Hermes to manage them here.")
                        .foregroundStyle(Theme.secondaryInk)
                }
            case .failed(let reason):
                Section {
                    Text("Couldn't load messaging apps: \(reason)").foregroundStyle(Theme.secondaryInk)
                    Button("Try Again") { Task { await apps.refresh() } }.disabled(!online)
                }
            case .ready:
                MessagingRequestsSection(apps: apps, online: online)
                // On the one section that's always there: a modifier on the Group would go on
                // every section, presenting the same sheet several times.
                setUpSection
                    .sheet(item: $connecting) { platform in
                        MessagingConnectSheet(apps: apps, platform: platform, isUnencrypted: isUnencrypted) {
                            connecting = nil
                        }
                        .environment(\.gatewayOnline, online)
                    }
                    .confirmationDialog(
                        "Remove \(removing?.displayName ?? "")?", isPresented: present($removing),
                        titleVisibility: .visible, presenting: removing
                    ) { user in
                        Button("Remove", role: .destructive) { Task { await apps.revoke(user) } }
                    } message: { user in
                        Text(
                            "They can't message your Bots on \(apps.name(of: user.platform)) until you approve them again."
                        )
                    }
                    .confirmationDialog(
                        "Install \(installing?.title ?? "")?", isPresented: present($installing),
                        titleVisibility: .visible, presenting: installing
                    ) { app in
                        Button("Install") { Task { await apps.install(app) } }
                    } message: { app in
                        Text(Self.installMessage(app))
                    }
                addSection
                pairedSection
            }
        }
        // Each section runs this; the first one loads.
        .task(id: online) {
            guard online, !loaded else { return }
            loaded = true
            await apps.refresh()
            await apps.refreshPairing()
        }
        .onChange(of: online) { _, isOnline in
            if !isOnline { loaded = false }
        }
    }

    // MARK: - Sections

    @ViewBuilder private var setUpSection: some View {
        Section {
            if apps.setUp.isEmpty {
                Text("No messaging apps yet.").foregroundStyle(Theme.secondaryInk)
            }
            ForEach(apps.setUp) { platform in
                MessagingPlatformRow(
                    platform: platform, status: apps.status(of: platform), check: apps.checks[platform.id],
                    online: online
                ) {
                    Task { await apps.test(platform) }
                }
            }
        } header: {
            Text("Your apps")
        } footer: {
            Text("Test asks Hermes whether people can reach your Bots there.")
        }
    }

    @ViewBuilder private var addSection: some View {
        let others = apps.notSetUp.filter { !Self.builtIn.contains($0.id) }
        let builtIn = Self.builtIn.compactMap { id in apps.notSetUp.first { $0.id == id } }
        if !builtIn.isEmpty || !others.isEmpty || !apps.catalog.isEmpty {
            Section {
                ForEach(builtIn) { platform in
                    LabeledContent(platform.name) {
                        Button("Connect…") { connecting = MessagingSetup.Platform(rawValue: platform.id) }
                            .disabled(!online)
                    }
                }
                if !others.isEmpty || !apps.catalog.isEmpty {
                    DisclosureGroup("More apps") {
                        ForEach(others) { platform in
                            LabeledContent(platform.name) {
                                // Ask Hermes's sheet says what's wrong when the main Bot can't take it.
                                Button("Set up with Hermes…") {
                                    model.askHermes(
                                        AppModel.messagingSetupRequest(for: platform), command: "hermes gateway setup")
                                }
                            }
                        }
                        ForEach(apps.catalog) { app in
                            catalogRow(app)
                        }
                    }
                }
            } header: {
                Text("Add an app")
            } footer: {
                if !others.isEmpty || !apps.catalog.isEmpty { Text("Your main Bot sets up the others in its chat.") }
            }
        }
    }

    /// A catalog app: Install, or the main Bot when Hermes won't install from here.
    private func catalogRow(_ app: MessagingCatalogApp) -> some View {
        LabeledContent {
            if apps.installing == app.id {
                ProgressView().controlSize(.small)
            } else if app.canInstall {
                Button("Install…") { installing = app }
                    .disabled(!online || apps.installing != nil)
            } else {
                Button("Set up with Hermes…") {
                    model.askHermes(
                        AppModel.messagingInstallRequest(for: app), command: "hermes plugins install \(app.name)")
                }
            }
        } label: {
            Text(app.title)
            if apps.installing == app.id {
                Text("Installing…")
            } else if let summary = app.summary, !summary.isEmpty {
                Text(summary)
            }
        }
    }

    /// Hermes's catalog note, when it has one, else what Install does.
    static func installMessage(_ app: MessagingCatalogApp) -> String {
        if let disclosure = app.disclosure, !disclosure.isEmpty { return disclosure }
        return String(localized: "Hermes adds it from its plugin catalog. Then you set it up.")
    }

    @ViewBuilder private var pairedSection: some View {
        if apps.pairingPhase == .ready, !apps.paired.isEmpty {
            Section {
                ForEach(apps.paired) { user in
                    LabeledContent {
                        Button("Remove…") { removing = user }
                            .disabled(!online || apps.busy.contains(user.id))
                    } label: {
                        Text(user.displayName)
                        Text("\(apps.name(of: user.platform)) · \(user.userId)")
                    }
                }
            } header: {
                Text("Allowed people")
            } footer: {
                Text("They can message your Bots on that app.")
            }
        }
    }

    /// Hermes connects these itself; the rest go through the main Bot.
    private static let builtIn = ["telegram", "whatsapp"]

    private func present<T>(_ item: Binding<T?>) -> Binding<Bool> {
        Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
    }
}

/// Someone waiting to message the Bots: Deny and Approve, as in "Waiting on you".
private struct MessagingRequestsSection: View {
    let apps: MessagingApps
    let online: Bool

    var body: some View {
        if apps.pairingPhase == .ready, !apps.requests.isEmpty {
            Section {
                ForEach(apps.requests) { request in
                    LabeledContent {
                        HStack(spacing: 8) {
                            Button("Deny") { apps.deny(request) }
                            Button("Approve") { Task { await apps.approve(request) } }
                                .buttonStyle(.borderedProminent)
                        }
                        .disabled(!online || apps.busy.contains(request.id))
                    } label: {
                        Text(request.displayName)
                        Text(MessagingText.asked(request, on: apps.name(of: request.platform)))
                    }
                }
            } header: {
                Text("Waiting for your OK")
            } footer: {
                Text("Deny hides a request here. Hermes drops it after an hour.")
            }
        }
    }
}

/// A platform, its status and its Test.
private struct MessagingPlatformRow: View {
    let platform: MessagingPlatform
    /// Hermes's, or Connecting… while it starts the app live (`MessagingApps.status(of:)`).
    let status: MessagingPlatform.Status
    let check: MessagingApps.Check?
    let online: Bool
    let test: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            LabeledContent {
                if check == .running {
                    ProgressView().controlSize(.small)
                } else {
                    Button("Test", action: test).disabled(!online)
                }
            } label: {
                Text(platform.name)
                HStack(spacing: 6) {
                    Circle().fill(dot).frame(width: 8, height: 8).accessibilityHidden(true)
                    Text(statusText).lineLimit(2)
                }
            }
            if let result {
                Text(result).font(.callout).foregroundStyle(Theme.secondaryInk)
            }
        }
    }

    private var statusText: String {
        switch status {
        case .connected: String(localized: "Connected")
        case .off: String(localized: "Off")
        case .starting(let detail), .failing(let detail): detail
        }
    }

    private var dot: Color {
        switch status {
        case .connected: .green
        case .off: Theme.secondaryInk
        case .starting: .orange
        case .failing: .red
        }
    }

    private var result: String? {
        switch check {
        case .passed(let text), .warning(let text), .failed(let text): text
        case .running, nil: nil
        }
    }
}

enum MessagingText {
    /// "Telegram · asked 6 min ago".
    static func asked(_ request: PairingRequest, on app: String) -> String {
        guard let minutes = request.ageMinutes else { return app }
        if minutes < 1 { return String(localized: "\(app) · asked just now") }
        let age = Duration.seconds(minutes * 60).formatted(.units(allowed: [.hours, .minutes], width: .abbreviated))
        return String(localized: "\(app) · asked \(age) ago")
    }
}

/// iPhone's Messaging apps page, pushed from Settings › Gateway.
struct MessagingAppsPage: View {
    let model: AppModel

    var body: some View {
        Form { MessagingAppsSections(model: model) }
            .formStyle(.grouped)
            .navigationTitle("Messaging apps")
    }
}

/// The row on Settings › Gateway that opens Messaging apps, in a Section of its own: what's
/// connected, or how many people wait. Hidden on a Hermes without the routes.
struct MessagingAppsEntry: View {
    let model: AppModel
    /// The Mac shows the page in place of Gateway.
    let open: () -> Void

    var body: some View {
        let apps = model.messaging
        if apps.phase != .unsupported {
            Section {
                #if os(macOS)
                    Button(action: open) {
                        LabeledContent {
                            HStack(spacing: 6) {
                                Text(summary(apps)).lineLimit(1)
                                Image(systemName: "chevron.right").foregroundStyle(.tertiary).accessibilityHidden(true)
                            }
                        } label: {
                            Text("Messaging apps").foregroundStyle(Theme.ink)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                #else
                    NavigationLink {
                        MessagingAppsPage(model: model)
                    } label: {
                        LabeledContent("Messaging apps", value: summary(apps))
                    }
                #endif
            }
            .task(id: model.isOnline) {
                // Enough to know whether this Hermes has them, and what to say beside the name.
                if model.isOnline, apps.phase != .ready { await apps.refresh() }
            }
        }
    }

    private func summary(_ apps: MessagingApps) -> String {
        if !apps.requests.isEmpty { return String(localized: "\(apps.requests.count) waiting") }
        let connected = apps.setUp.filter { apps.status(of: $0) == .connected }.map(\.name)
        if !connected.isEmpty { return connected.formatted(.list(type: .and)) }
        return apps.phase == .ready ? String(localized: "None") : ""
    }
}
