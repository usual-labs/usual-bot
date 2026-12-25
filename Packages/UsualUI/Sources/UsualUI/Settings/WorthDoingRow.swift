import HermesKit
import SwiftUI

/// One thing worth doing on the gateway, with its one button: Settings › Gateway and "You're in".
/// Fix and Update of the Usual Bot plugin draft a message; they don't run Hermes's installer.
/// A Hermes update and a restart still ask first. Config problems and plugin updates open their
/// list in a sheet.
struct WorthDoingRow: View {
    let model: AppModel
    let row: WorthDoing
    /// Ask Hermes's sheet: put the drafted message in that sheet's own box, rather than closing it.
    var fillAskHermes: ((String) -> Void)? = nil

    #if os(iOS)
        /// iPhone's Settings sheet: a draft opens the main Bot's chat, so Settings closes onto it.
        @Environment(\.closeSettings) private var closeSettings
    #endif
    @State private var confirms = false
    /// Replies and routines an update would wait for, read when Update is pressed.
    @State private var runningWork: Int?
    @State private var isAsking = false
    @State private var showsList = false
    /// Ask Hermes on what the list picked, once it has closed: a sheet can't open while one closes.
    @State private var pendingAsk: (@MainActor () -> Void)?

    private var checkup: GatewayCheckup { model.checkup }
    private var name: String { model.activeGateway?.displayName ?? String(localized: "Hermes") }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(Theme.ink)
                subtitle
                    .scaledFont(size: 13)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            control
        }
        .padding(.vertical, 2)
        .confirmationDialog(confirmTitle, isPresented: $confirms, titleVisibility: .visible) {
            Button(verb) { run() }
        } message: {
            confirmMessage
        }
        .sheet(
            isPresented: $showsList,
            onDismiss: {
                let ask = pendingAsk
                pendingAsk = nil
                ask?()
            }
        ) {
            list
        }
    }

    @ViewBuilder private var list: some View {
        switch row {
        case .pluginUpdates:
            PluginUpdatesSheet(model: model, close: { showsList = false }) { plugin, problem in
                pendingAsk = { model.askToFix(plugin, problem: problem) }
                showsList = false
            }
        case .configProblems:
            ConfigProblemsSheet(model: model, close: { showsList = false }) { issue, profile in
                pendingAsk = { model.askToFix(issue, profile: profile) }
                showsList = false
            }
        default: EmptyView()
        }
    }

    // MARK: - Text

    private var title: String {
        NeedsYou.title(row, bot: { model.botName(profile: $0) }, pluginUpdates: pluginUpdateCount)
    }

    private var pluginUpdateCount: Int { checkup.plugins.rows.count { !$0.needsFixing } }

    /// "In Ops", "In Ops and Forge", or "In 3 Bots".
    private func inBots(_ profiles: [String]) -> String {
        let names = profiles.map { model.botName(profile: $0) }
        switch names.count {
        case 1: return String(localized: "In \(names[0])")
        case 2: return String(localized: "In \(names[0]) and \(names[1])")
        default: return String(AttributedString(localized: "In ^[\(names.count) Bot](inflect: true)").characters)
        }
    }

    @ViewBuilder private var subtitle: some View {
        switch row {
        case .pluginMissing(let profiles):
            switch checkup.pluginProgress {
            case nil:
                if profiles.contains("default") || profiles.isEmpty {
                    secondary("Needs the Usual Bot plugin")
                } else {
                    Text(NeedsYou.names(profiles, bot: { model.botName(profile: $0) }))
                        .foregroundStyle(Theme.secondaryInk)
                }
            case .installing: secondary("Installing the plugin…")
            case .restarting: secondary("Restarting Hermes…")
            case .needsRestart: Text("Installed. Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk)
            case .done: secondary("On")
            case .failed(let message): Text(message).foregroundStyle(Theme.danger)
            }
        case .pluginBroken(let profiles):
            Text(NeedsYou.names(profiles, bot: { model.botName(profile: $0) }))
                .foregroundStyle(Theme.secondaryInk)
        case .usualPluginUpdate(let version):
            Text(version).foregroundStyle(Theme.secondaryInk)
        case .pluginRestart:
            if checkup.isRestarting {
                secondary("Restarting Hermes…")
            } else if let problem = checkup.restartProblem {
                Text(problem).foregroundStyle(Theme.danger)
            } else {
                Text(RestartWords.owed(in: model))
                    .foregroundStyle(Theme.needsYouInk)
            }
        case .hermesUpdate(_, let current):
            switch checkup.updateProgress {
            case nil:
                if let current { secondary("You have \(current)") }
            case .starting: secondary("Starting…")
            case .waiting(let count): secondary("Waiting for ^[\(count) reply](inflect: true) to finish")
            case .updating: secondary("Updating…")
            case .restarting: secondary("Restarting Hermes…")
            case .done(let version):
                if let version { secondary("Updated to \(version)") } else { secondary("Updated") }
            case .cancelled: secondary("Update cancelled")
            case .failed(let message): Text(message).foregroundStyle(Theme.danger)
            }
        case .thisMacOnly:
            secondary("Hermes answers only this Mac")
        case .configProblems:
            Text(inBots(checkup.config.bots.map(\.profile))).foregroundStyle(Theme.secondaryInk)
        case .pluginUpdates:
            pluginSubtitle
        }
    }

    @ViewBuilder private var pluginSubtitle: some View {
        let plugins = checkup.plugins
        let steps = Array(plugins.progress.values)
        if plugins.isUpdatingAll || steps.contains(where: \.isRunning) {
            secondary("Updating…")
        } else if plugins.needsRestart {
            Text("Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk)
        } else if !steps.isEmpty, plugins.waiting.isEmpty {
            secondary("Updated")
        } else {
            let profiles = plugins.rows.map(\.profile).reduce(into: [String]()) {
                if !$0.contains($1) { $0.append($1) }
            }
            Text(inBots(profiles)).foregroundStyle(Theme.secondaryInk)
        }
    }

    private func secondary(_ text: LocalizedStringKey) -> some View {
        Text(text).foregroundStyle(Theme.secondaryInk)
    }

    // MARK: - The button

    @ViewBuilder private var control: some View {
        switch row {
        case .pluginMissing, .pluginBroken:
            switch checkup.pluginProgress {
            case .installing, .restarting: ProgressView().controlSize(.small)
            case .done, .needsRestart: done
            case .failed: draftButton("Fix")
            case nil: draftButton("Fix")
            }
        case .usualPluginUpdate:
            draftButton("Update")
        case .pluginRestart:
            if checkup.isRestarting {
                ProgressView().controlSize(.small)
            } else if checkup.canRestart {
                button("Restart")
            }
        case .hermesUpdate:
            switch checkup.updateProgress {
            case .some(let progress) where progress.canCancel:
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Button("Cancel") { Task { await checkup.cancelUpdate() } }
                        .clickable()
                }
            case .restarting: ProgressView().controlSize(.small)
            case .done: done
            case .failed: button("Try Again")
            default: button("Update")
            }
        case .thisMacOnly:
            Link("How", destination: Self.reachGuide)
                .clickable()
        case .configProblems, .pluginUpdates:
            Button("Review") { showsList = true }
                .clickable()
        }
    }

    private var done: some View {
        Image(systemName: "checkmark")
            .foregroundStyle(Theme.ink)
            .accessibilityLabel(Text("Done"))
    }

    private func button(_ title: LocalizedStringKey) -> some View {
        Button(title) { ask() }
            .disabled(isAsking || !model.link.isOnline)
            .clickable()
    }

    /// Drafts: no confirmation, and nothing runs. Settings › Plugins is what installs.
    private func draftButton(_ title: LocalizedStringKey) -> some View {
        Button(title) { draft() }
            .disabled(!model.link.isOnline)
            .clickable()
    }

    private func draft() {
        guard let message = NeedsYou.message(.worthDoing(row), in: model) else { return }
        if let fillAskHermes {
            fillAskHermes(message)
        } else {
            NeedsYou.draft(.worthDoing(row), in: model)
            #if os(iOS)
                closeSettings?()
            #endif
        }
    }

    private func ask() {
        switch row {
        case .hermesUpdate: break
        case .pluginRestart:
            Task {
                await checkup.readRunningForRestart()
                confirms = true
            }
            return
        case .pluginMissing, .pluginBroken, .usualPluginUpdate:
            draft()
            return
        default:
            confirms = true
            return
        }
        // What stops is part of the question, so it's read first.
        isAsking = true
        Task {
            runningWork = await checkup.runningWork()
            isAsking = false
            confirms = true
        }
    }

    // MARK: - Asking first

    private var verb: LocalizedStringKey {
        switch row {
        case .pluginMissing, .pluginBroken: "Fix"
        case .usualPluginUpdate: "Update"
        case .pluginRestart: "Restart"
        default: "Update"
        }
    }

    private var confirmTitle: String {
        switch row {
        case .hermesUpdate: String(localized: "Update Hermes on \(name)?")
        case .pluginRestart: String(localized: "Restart Hermes?")
        case .pluginMissing, .pluginBroken, .usualPluginUpdate, .thisMacOnly, .configProblems, .pluginUpdates: ""
        }
    }

    private var confirmMessage: Text {
        switch row {
        case .hermesUpdate:
            if let runningWork, runningWork > 0 {
                Text("Hermes waits for ^[\(runningWork) running reply](inflect: true), then restarts.")
            } else {
                Text("Bots stop answering for a minute while Hermes restarts.")
            }
        case .pluginRestart: Text(RestartWords.confirm(running: checkup.runningAtRestart))
        case .pluginMissing, .pluginBroken, .usualPluginUpdate, .thisMacOnly, .configProblems, .pluginUpdates:
            Text(verbatim: "")
        }
    }

    private func run() {
        switch row {
        case .pluginRestart: Task { await checkup.restartToFinish() }
        case .hermesUpdate:
            checkup.dismissUpdateProgress()
            checkup.startUpdate()
        case .pluginMissing, .pluginBroken, .usualPluginUpdate, .thisMacOnly, .configProblems, .pluginUpdates:
            break
        }
    }

    static let reachGuide = URL(
        string:
            "https://github.com/usual-labs/usual-bot/blob/main/docs/guides/user-guide.md#reach-hermes-from-your-iphone"
    )!
}

/// Settings › Gateway has something worth doing: a small dot by its entry and on the Settings
/// button.
struct WorthDoingMark: View {
    let count: Int

    var body: some View {
        Circle()
            .fill(Theme.updateDot)
            .zoomedFrame(width: 8, height: 8)
            .accessibilityElement()
            .accessibilityLabel(Text("^[\(count) thing](inflect: true) worth doing"))
    }
}
