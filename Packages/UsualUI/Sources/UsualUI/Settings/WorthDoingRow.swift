import HermesKit
import SwiftUI

/// One thing worth doing on the gateway, with its one button: Settings › Gateway and "You're in".
/// Install and Update ask first in one sentence, then show how they're getting on in the row.
struct WorthDoingRow: View {
    let model: AppModel
    let row: WorthDoing

    @State private var confirms = false
    /// Replies and routines an update would wait for, read when Update is pressed.
    @State private var runningWork: Int?
    @State private var isAsking = false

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
    }

    // MARK: - Text

    private var title: String {
        switch row {
        case .notifications: String(localized: "Notifications with the app closed")
        case .hermesUpdate(let version, _):
            version.map { String(localized: "Hermes \($0) is out") } ?? String(localized: "A Hermes update is out")
        case .thisMacOnly: String(localized: "iPhone can't connect")
        }
    }

    @ViewBuilder private var subtitle: some View {
        switch row {
        case .notifications(let isUpdate):
            switch checkup.pluginProgress {
            case nil:
                secondary(isUpdate ? "The Usual Bot plugin has an update" : "Needs the Usual Bot plugin")
            case .installing: secondary(isUpdate ? "Updating the plugin…" : "Installing the plugin…")
            case .restarting: secondary("Restarting Hermes…")
            case .needsRestart: Text("Installed. Restart Hermes to finish.").foregroundStyle(Theme.needsYouInk)
            case .done: secondary("On")
            case .failed(let message): Text(message).foregroundStyle(Theme.danger)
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
        }
    }

    private func secondary(_ text: LocalizedStringKey) -> some View {
        Text(text).foregroundStyle(Theme.secondaryInk)
    }

    // MARK: - The button

    @ViewBuilder private var control: some View {
        switch row {
        case .notifications(let isUpdate):
            switch checkup.pluginProgress {
            case .installing, .restarting: ProgressView().controlSize(.small)
            case .done, .needsRestart: done
            case .failed: button("Try Again")
            case nil: button(isUpdate ? "Update" : "Install")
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

    private func ask() {
        guard case .hermesUpdate = row else {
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
        case .notifications(let isUpdate): isUpdate ? "Update" : "Install"
        default: "Update"
        }
    }

    private var confirmTitle: String {
        switch row {
        case .notifications(let isUpdate):
            isUpdate
                ? String(localized: "Update the Usual Bot plugin?") : String(localized: "Install the Usual Bot plugin?")
        case .hermesUpdate: String(localized: "Update Hermes on \(name)?")
        case .thisMacOnly: ""
        }
    }

    private var confirmMessage: Text {
        switch row {
        case .notifications:
            // Hermes rates it "caution" (it reads the browser's version and mentions sudo), and
            // installing accepts that: `UsualPlugin.install`.
            Text("Hermes adds it to every Bot from GitHub, accepting its “caution” rating, and may restart.")
        case .hermesUpdate:
            if let runningWork, runningWork > 0 {
                Text("Hermes waits for ^[\(runningWork) running reply](inflect: true), then restarts.")
            } else {
                Text("Bots stop answering for a minute while Hermes restarts.")
            }
        case .thisMacOnly: Text(verbatim: "")
        }
    }

    private func run() {
        switch row {
        case .notifications: Task { await checkup.installThePlugin() }
        case .hermesUpdate:
            checkup.dismissUpdateProgress()
            checkup.startUpdate()
        case .thisMacOnly: break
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
