import HermesKit
import SwiftUI

/// The Plugins sheet, from the Mac sidebar's footer: one card with the Usual Bot plugin, a Bot's
/// browser and a Bot's computer, each with its status and at most one button. The app installs
/// and updates its own plugin; anything else goes to the main Bot as a goal through Ask Hermes,
/// never as commands to copy.
struct PluginsSettings: View {
    let model: AppModel
    /// Goes up each time the sheet's Check Again is pressed, which looks again.
    var checks = 0
    /// Closes the sheet, then opens Ask Hermes on this request.
    let ask: (String) -> Void

    var body: some View {
        if model.isSignedIn {
            let bots = model.contacts.filter { $0.kind == .agent }.sorted {
                $0.name.localizedStandardCompare($1.name) == .orderedAscending
            }
            Section {
                PluginRow(model: model, bots: bots, ask: ask)
                BrowserRow(model: model, bots: bots, ask: ask)
                ComputerRow(model: model, bots: bots, ask: ask)
                    .task(id: Check(bots: bots.map(\.id), count: checks)) { await refresh(bots) }
            }
        } else {
            Section { Text("You're not connected to Hermes. Sign in from the main window.") }
        }
    }

    private struct Check: Equatable {
        let bots: [Contact.ID]
        let count: Int
    }

    private func refresh(_ bots: [Contact]) async {
        await withTaskGroup(of: Void.self) { group in
            let push = model.push
            group.addTask { await push.refresh() }
            for bot in bots {
                let browser = model.browser(for: bot)
                let screen = model.screen(for: bot)
                group.addTask { await browser.refresh() }
                group.addTask { await screen.refresh() }
            }
        }
    }
}

/// A row of the card: an icon, a title, one short line, the status on the right, and at most one
/// button under the line. VoiceOver reads it as one element, status included.
struct PluginsCardRow<Status: View, Action: View>: View {
    let symbol: String
    let title: LocalizedStringKey
    let line: Text
    /// An error shows in one line, with all of it on hover.
    let lines: Int
    let status: Status
    let action: Action

    init(
        symbol: String, title: LocalizedStringKey, line: Text, lines: Int = 2,
        @ViewBuilder status: () -> Status, @ViewBuilder action: () -> Action
    ) {
        self.symbol = symbol
        self.title = title
        self.line = line
        self.lines = lines
        self.status = status()
        self.action = action()
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .scaledFont(size: 17)
                .frame(width: 24)
                .foregroundStyle(Theme.secondaryInk)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(Theme.ink)
                    line
                        .scaledFont(size: 13)
                        .lineLimit(lines)
                        .fixedSize(horizontal: false, vertical: true)
                }
                action
            }
            Spacer(minLength: 8)
            status
                .multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}

/// A status that's still being read.
struct PluginsChecking: View {
    var body: some View {
        ProgressView()
            .controlSize(.small)
            .accessibilityLabel(Text("Checking"))
    }
}

/// The `usual-bot` plugin: Installed, Update available, Not installed, an older one, or Hermes's
/// error. Install and Update go through Hermes's own installer, into every Bot, once you say yes
/// to its "caution" rating. When the installer fails, Ask Hermes hands the job to the main Bot.
private struct PluginRow: View {
    let model: AppModel
    let bots: [Contact]
    let ask: (String) -> Void

    @State private var confirmsInstall = false
    @State private var confirmsRestart = false
    @State private var isInstalling = false
    /// Hermes's installer refused, in its words.
    @State private var problem: String?
    @State private var needsRestart = false
    @State private var isRestarting = false
    /// This Hermes has no restart route, so the line says to restart it where it runs.
    @State private var canRestart = true
    @State private var restartProblem: String?

    private var push: PushSettings { model.push }
    private var hasOldPlugin: Bool { bots.contains { model.browser(for: $0).usesOldPlugin } }
    private var offersInstall: Bool { push.phase == .notInstalled || push.needsUpdate }
    private var isUpdate: Bool { push.needsUpdate || hasOldPlugin }

    var body: some View {
        PluginsCardRow(
            symbol: "puzzlepiece.extension", title: "Usual Bot plugin", line: line,
            lines: (problem ?? restartProblem) != nil ? 1 : 2
        ) {
            status
        } action: {
            action
        }
        .help(problem ?? restartProblem ?? "")
    }

    private var line: Text {
        if let problem {
            return Text(problem).foregroundStyle(Theme.danger)
        }
        if isRestarting { return Text("Restarting Hermes…").foregroundStyle(Theme.secondaryInk) }
        if let restartProblem {
            return Text(restartProblem).foregroundStyle(Theme.danger)
        }
        if needsRestart { return Text("Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk) }
        if isInstalling {
            return (isUpdate ? Text("Updating…") : Text("Installing…")).foregroundStyle(Theme.secondaryInk)
        }
        if case .failed(let message) = push.phase {
            return Text(message).foregroundStyle(Theme.danger)
        }
        if push.phase == .ready {
            return Text(
                "Notifications, the browser view and private key cards. One copy, linked into every Bot, including new ones."
            )
            .foregroundStyle(Theme.secondaryInk)
        }
        return Text("Notifications, the browser view and private key cards.").foregroundStyle(Theme.secondaryInk)
    }

    @ViewBuilder private var status: some View {
        if isInstalling || isRestarting {
            PluginsChecking()
        } else {
            switch push.phase {
            case .loading: PluginsChecking()
            case .ready where push.needsUpdate: Text("Update available").foregroundStyle(Theme.needsYouInk)
            case .ready: Text("Installed").foregroundStyle(Theme.secondaryInk)
            case .notInstalled:
                // An older `usual-browser` still serves the browser view, so it's not nothing.
                Text(hasOldPlugin ? "Older version" : "Not installed").foregroundStyle(Theme.needsYouInk)
            case .failed: Text("Couldn't check").foregroundStyle(Theme.danger)
            }
        }
    }

    @ViewBuilder private var action: some View {
        if isInstalling || isRestarting {
            EmptyView()
        } else if problem != nil {
            small("Ask Hermes") {
                ask(PluginRequests.installPlugin(error: problem))
            }
        } else if needsRestart {
            if canRestart {
                small("Restart") { confirmsRestart = true }
                    .disabled(!model.link.isOnline)
                    .confirmationDialog("Restart Hermes?", isPresented: $confirmsRestart, titleVisibility: .visible) {
                        Button("Restart") { restart() }
                    } message: {
                        Text("Bots stop answering for a moment while it restarts.")
                    }
            }
        } else if offersInstall {
            small(isUpdate ? "Update" : "Install") { confirmsInstall = true }
                .disabled(!model.link.isOnline)
                .confirmationDialog(
                    isUpdate ? "Update the Usual Bot plugin?" : "Install the Usual Bot plugin?",
                    isPresented: $confirmsInstall, titleVisibility: .visible
                ) {
                    Button(isUpdate ? "Update" : "Install") { install() }
                } message: {
                    // The same sentence as Settings › Gateway's row (`WorthDoingRow`): installing
                    // accepts Hermes's "caution" rating (`UsualPlugin.install`).
                    Text("Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.")
                }
        }
    }

    private func small(_ title: LocalizedStringKey, perform: @escaping () -> Void) -> some View {
        Button(title, action: perform)
            .controlSize(.small)
            .fixedSize()
            .clickable()
    }

    private func install() {
        isInstalling = true
        problem = nil
        restartProblem = nil
        Task {
            do {
                needsRestart = try await model.installPlugin()
            } catch {
                problem = AppModel.describe(error)
            }
            isInstalling = false
        }
    }

    private func restart() {
        isRestarting = true
        restartProblem = nil
        Task {
            do {
                if try await model.checkup.restartHermes() {
                    needsRestart = false
                } else {
                    canRestart = false
                }
            } catch {
                restartProblem = String(localized: "Hermes didn't restart. \(AppModel.describe(error))")
            }
            isRestarting = false
        }
    }
}
