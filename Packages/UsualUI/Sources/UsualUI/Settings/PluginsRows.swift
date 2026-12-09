import HermesKit
import SwiftUI

/// Who browses signed in as you. Set Up… picks the Bots, and the main Bot gets the goal.
struct BrowserRow: View {
    let model: AppModel
    let bots: [Contact]
    let ask: (String) -> Void

    @State private var picks = false
    /// What the picker asked for, sent once it has closed: a sheet can't open while one closes.
    @State private var request: String?

    var body: some View {
        let browsers = bots.map { model.browser(for: $0) }
        let summary = PluginSummary.browser(
            plugin: Self.hasPlugin(browsers.map(\.hasPlugin)),
            on: zip(bots, browsers).filter { $0.1.isAvailable }.map { $0.0.name }, of: bots.count)
        PluginsCardRow(
            symbol: "globe", title: "Bot's Browser",
            line: Text("Watch a Bot browse, signed in as you.").foregroundStyle(Theme.secondaryInk)
        ) {
            switch summary {
            case .checking: PluginsChecking()
            case .needsPlugin: Text("Needs the plugin").foregroundStyle(Theme.secondaryInk)
            case .off: Text("Off").foregroundStyle(Theme.secondaryInk)
            case .on(let names): Text(names).foregroundStyle(Theme.ink)
            }
        } action: {
            if summary == .off || Self.isOn(summary) {
                Button("Set Up…") { picks = true }
                    .controlSize(.small)
                    .fixedSize()
                    .clickable()
            }
        }
        .sheet(
            isPresented: $picks,
            onDismiss: {
                guard let request else { return }
                self.request = nil
                ask(request)
            }
        ) {
            BrowserPicker(
                bots: zip(bots, browsers).map {
                    BrowserPicker.Choice(
                        id: $0.0.id, bot: BotProfile(name: $0.0.name, profile: $0.1.profile),
                        isOn: $0.1.isAvailable)
                },
                close: { picks = false },
                ask: { message in
                    request = message
                    picks = false
                }
            )
            .zoomedFrame(width: 400, height: 440)
        }
    }

    private static func isOn(_ summary: PluginSummary.Browser) -> Bool {
        if case .on = summary { return true }
        return false
    }

    /// One Bot's answer settles it; until one answers, it isn't known.
    private static func hasPlugin(_ answers: [Bool?]) -> Bool? {
        if answers.contains(true) { return true }
        return answers.contains(false) ? false : nil
    }
}

/// "Who can browse signed in as you?": every Bot with a checkbox, the ones that do now checked.
/// Ask Hermes… is on once the choice differs from now.
struct BrowserPicker: View {
    struct Choice: Identifiable {
        let id: Contact.ID
        let bot: BotProfile
        /// Browses with your real profile now.
        let isOn: Bool
    }

    let bots: [Choice]
    let close: () -> Void
    let ask: (String) -> Void

    @State private var chosen: Set<Contact.ID>

    init(bots: [Choice], close: @escaping () -> Void, ask: @escaping (String) -> Void) {
        self.bots = bots
        self.close = close
        self.ask = ask
        _chosen = State(initialValue: Set(bots.filter(\.isOn).map(\.id)))
    }

    private var turnsOn: [BotProfile] { bots.filter { !$0.isOn && chosen.contains($0.id) }.map(\.bot) }
    private var turnsOff: [BotProfile] { bots.filter { $0.isOn && !chosen.contains($0.id) }.map(\.bot) }

    var body: some View {
        SheetForm(
            title: Text("Who can browse signed in as you?"), cancel: close,
            action: SheetAction(
                title: "Ask Hermes…", isEnabled: !turnsOn.isEmpty || !turnsOff.isEmpty, isDefault: false
            ) {
                ask(PluginRequests.browser(on: turnsOn, off: turnsOff))
            }
        ) {
            Form {
                Section {
                    ForEach(bots) { choice in
                        HStack {
                            Toggle(choice.bot.name, isOn: binding(choice.id))
                                #if os(macOS)
                                    .toggleStyle(.checkbox)
                                #endif
                                .accessibilityHint(
                                    choice.isOn ? Text("Browses signed in as you now") : Text(verbatim: ""))
                            Spacer(minLength: 8)
                            if choice.isOn {
                                Text("On")
                                    .foregroundStyle(Theme.secondaryInk)
                                    .accessibilityHidden(true)
                            }
                        }
                    }
                } header: {
                    Text("They get your browser's sign-ins.")
                }
            }
        }
    }

    private func binding(_ id: Contact.ID) -> Binding<Bool> {
        Binding(
            get: { chosen.contains(id) },
            set: { isOn in
                if isOn { chosen.insert(id) } else { chosen.remove(id) }
            })
    }
}

/// A Bot's computer, summed up from every Bot's `display.status`. Hermes provides it; Set Up…
/// asks the main Bot to install what it needs.
struct ComputerRow: View {
    let model: AppModel
    let bots: [Contact]
    let ask: (String) -> Void

    var body: some View {
        let summary = PluginSummary.computer(bots.map { (name: $0.name, status: model.screen(for: $0).status) })
        PluginsCardRow(symbol: "display", title: "Bot's Computer", line: line(summary)) {
            switch summary {
            case .checking: PluginsChecking()
            case .unsupported: Text("Not on this gateway").foregroundStyle(Theme.secondaryInk)
            case .notInstalled: Text("Not installed").foregroundStyle(Theme.needsYouInk)
            case .ready(nil): Text("Ready").foregroundStyle(Theme.ink)
            case .ready(let names?): Text("Ready for \(names)").foregroundStyle(Theme.ink)
            case .on(let names): Text("On for \(names)").foregroundStyle(Theme.ink)
            }
        } action: {
            if summary == .notInstalled {
                Button("Set Up…") { ask(PluginRequests.computer) }
                    .disabled(!model.link.isOnline)
                    .controlSize(.small)
                    .fixedSize()
                    .clickable()
            }
        }
    }

    private func line(_ summary: PluginSummary.Computer) -> Text {
        summary == .unsupported
            ? Text("Needs a Linux gateway or a Docker sandbox.").foregroundStyle(Theme.secondaryInk)
            : Text("A Linux desktop a Bot can use.").foregroundStyle(Theme.secondaryInk)
    }
}
