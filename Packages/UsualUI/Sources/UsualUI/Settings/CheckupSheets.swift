import HermesKit
import SwiftUI

/// Behind Settings › Gateway's "plugin updates" row: each plugin with an update, in its Bot, with
/// Update, and Update All when there's more than one. Each update asks first in one sentence. A
/// plugin Hermes won't update says why and offers Ask Hermes.
struct PluginUpdatesSheet: View {
    let model: AppModel
    let close: () -> Void
    /// Closes the sheet, then opens Ask Hermes on this plugin with what went wrong.
    let ask: (PluginUpdateRow, String?) -> Void

    @State private var confirmsAll = false
    @State private var confirmsRestart = false
    @State private var isRestarting = false
    /// This Hermes has no restart route, so the line says to restart it where it runs.
    @State private var canRestart = true
    @State private var restartProblem: String?

    private var plugins: PluginUpdates { model.checkup.plugins }

    var body: some View {
        SheetForm(title: Text("Plugin Updates"), action: SheetAction(title: "Done", perform: close)) {
            Form {
                Section {
                    ForEach(plugins.rows) { row in
                        PluginUpdateLine(model: model, row: row, ask: { ask(row, $0) })
                    }
                    if plugins.waiting.count > 1 {
                        Button("Update All…") { confirmsAll = true }
                            .disabled(!model.link.isOnline || plugins.isUpdatingAll)
                            .clickable()
                            .confirmationDialog(
                                "Update ^[\(plugins.waiting.count) plugin](inflect: true)?",
                                isPresented: $confirmsAll, titleVisibility: .visible
                            ) {
                                Button("Update All") { Task { await plugins.updateAll() } }
                            } message: {
                                Text("Hermes updates each from where it came, one at a time.")
                            }
                    }
                } footer: {
                    Text("The Usual Bot plugin updates from its own row.")
                }
                if plugins.needsRestart { restartSection }
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 480, height: 420)
        #endif
    }

    @ViewBuilder private var restartSection: some View {
        Section {
            HStack(spacing: 12) {
                Group {
                    if isRestarting {
                        Text("Restarting Hermes…").foregroundStyle(Theme.secondaryInk)
                    } else if let restartProblem {
                        Text(restartProblem).foregroundStyle(Theme.danger)
                    } else if canRestart {
                        Text("Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk)
                    } else {
                        Text("Restart Hermes where it runs to finish.").foregroundStyle(Theme.needsYouInk)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                if isRestarting {
                    ProgressView().controlSize(.small)
                } else if canRestart {
                    Button("Restart") {
                        Task {
                            await model.checkup.readRunningForRestart()
                            confirmsRestart = true
                        }
                    }
                    .disabled(!model.link.isOnline)
                    .clickable()
                    .confirmationDialog(
                        "Restart Hermes?", isPresented: $confirmsRestart, titleVisibility: .visible
                    ) {
                        Button("Restart") { restart() }
                    } message: {
                        Text(RestartWords.confirm(running: model.checkup.runningAtRestart))
                    }
                }
            }
        }
    }

    private func restart() {
        isRestarting = true
        restartProblem = nil
        Task {
            do {
                if !(try await model.checkup.restartHermes()) { canRestart = false }
            } catch {
                restartProblem = String(localized: "Hermes didn't restart. \(AppModel.describe(error))")
            }
            isRestarting = false
        }
    }
}

/// One plugin: its name, versions and Bot, how its update is getting on, and its one button.
private struct PluginUpdateLine: View {
    let model: AppModel
    let row: PluginUpdateRow
    let ask: (String?) -> Void

    @State private var confirms = false

    private var progress: PluginUpdateProgress? { model.checkup.plugins.progress[row.id] }
    private var bot: String { model.botName(profile: row.profile) }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(row.check.name).foregroundStyle(Theme.ink)
                Text(details).foregroundStyle(Theme.secondaryInk).scaledFont(size: 13)
                if let line { line.scaledFont(size: 13).fixedSize(horizontal: false, vertical: true) }
            }
            Spacer(minLength: 8)
            control
        }
        .padding(.vertical, 2)
        .confirmationDialog(
            "Update \(row.check.name) in \(bot)?", isPresented: $confirms, titleVisibility: .visible
        ) {
            Button("Update") { Task { await model.checkup.plugins.update(row) } }
        } message: {
            Text("Hermes updates it from where it came and reloads it.")
        }
    }

    /// "1.4.0 → 1.5.2 · Forge".
    private var details: String {
        let versions: String? =
            switch (PluginCheck.short(row.check.current), PluginCheck.short(row.check.latest)) {
            case (let current?, let latest?): "\(current) → \(latest)"
            case (nil, let latest?): String(localized: "Version \(latest) is out")
            default: nil
            }
        return [versions, bot].compactMap(\.self).joined(separator: " · ")
    }

    private var line: Text? {
        if row.needsFixing {
            // Hermes's own words name a terminal command; they go to the main Bot instead.
            return Text("Its update address changed, so Hermes won't update it.").foregroundStyle(Theme.needsYouInk)
        }
        switch progress {
        case nil: return nil
        case .updating: return Text("Updating…").foregroundStyle(Theme.secondaryInk)
        case .done(let restart):
            return restart
                ? Text("Updated. Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk)
                : Text("Updated").foregroundStyle(Theme.secondaryInk)
        case .needsReview(let message): return Text(message).foregroundStyle(Theme.needsYouInk)
        case .failed(let message): return Text(message).foregroundStyle(Theme.danger)
        }
    }

    @ViewBuilder private var control: some View {
        if row.needsFixing {
            small("Ask Hermes") { ask(nil) }
        } else {
            switch progress {
            case .updating: ProgressView().controlSize(.small)
            case .done:
                Image(systemName: "checkmark")
                    .foregroundStyle(Theme.ink)
                    .accessibilityLabel(Text("Done"))
            case .needsReview(let message): small("Ask Hermes") { ask(message) }
            case .failed: small("Try Again") { confirms = true }.disabled(!model.link.isOnline)
            case nil:
                small("Update") { confirms = true }
                    .disabled(!model.link.isOnline || model.checkup.plugins.isUpdatingAll)
            }
        }
    }

    private func small(_ title: LocalizedStringKey, perform: @escaping () -> Void) -> some View {
        Button(title, action: perform)
            .fixedSize()
            .clickable()
    }
}

/// Behind Settings › Gateway's "config problems" row: what Hermes ignores in each Bot's
/// config.yaml, grouped by Bot, each with Ask Hermes to Fix.
struct ConfigProblemsSheet: View {
    let model: AppModel
    let close: () -> Void
    /// Closes the sheet, then opens Ask Hermes on fixing this problem in this Bot's profile.
    let ask: (ConfigIssue, String) -> Void

    var body: some View {
        let bots = model.checkup.config.bots
        SheetForm(title: Text("Config Problems"), action: SheetAction(title: "Done", perform: close)) {
            Form {
                ForEach(bots) { bot in
                    Section {
                        ForEach(bot.issues, id: \.self) { issue in
                            ConfigIssueLine(issue: issue, isOnline: model.link.isOnline) { ask(issue, bot.profile) }
                        }
                    } header: {
                        Text(model.botName(profile: bot.profile))
                    } footer: {
                        if bot.id == bots.last?.id { Text("Hermes skips these parts of each Bot's config.yaml.") }
                    }
                }
            }
        }
        #if os(macOS)
            .zoomedFrame(width: 480, height: 420)
        #endif
    }
}

private struct ConfigIssueLine: View {
    let issue: ConfigIssue
    let isOnline: Bool
    let ask: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: issue.isError ? "xmark.octagon" : "exclamationmark.triangle")
                .foregroundStyle(issue.isError ? Theme.danger : Theme.needsYouInk)
                .accessibilityLabel(issue.isError ? Text("Error") : Text("Warning"))
            VStack(alignment: .leading, spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(issue.message).foregroundStyle(Theme.ink)
                    if !issue.hint.isEmpty {
                        Text(issue.hint).foregroundStyle(Theme.secondaryInk).scaledFont(size: 13)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Button("Ask Hermes to Fix", action: ask)
                    .disabled(!isOnline)
                    .fixedSize()
                    .clickable()
            }
        }
        .padding(.vertical, 2)
    }
}
