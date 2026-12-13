import HermesKit
import SwiftUI

/// Pause Every Bot or Resume All, and each paused Bot with its own Resume. In Settings › General,
/// where iPhone has it beside the chat list's menu; the Mac also has it in the app menu and the
/// menu bar item.
struct PauseAllSection: View {
    let model: AppModel
    @AppStorage(AppPreferences.advancedViewKey) private var advanced = false

    var body: some View {
        let pausing = BotPausing(model)
        let paused = model.pausableBots.filter { pausing.pauses.isPaused($0.id) }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        Section {
            ForEach(paused) { bot in
                HStack(spacing: 10) {
                    AgentAvatar(contact: bot.with(activity: .idle), size: 26)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(bot.name).foregroundStyle(Theme.ink).lineLimit(1)
                        if let pause = pausing.pauses.pause(for: bot.id) {
                            Text(PauseWording.since(pause.since))
                                .font(.caption)
                                .foregroundStyle(Theme.secondaryInk)
                        }
                        if let problem = pausing.pauses.problem(for: bot.id) {
                            Text(problem).font(.caption).foregroundStyle(Theme.danger)
                        }
                    }
                    Spacer(minLength: 8)
                    if pausing.pauses.isBusy(bot.id) {
                        ProgressView().controlSize(.small)
                    } else {
                        Button("Resume") { pausing.toggle(bot) }
                            .disabled(pausing.unavailable != nil)
                            .accessibilityLabel(Text("Resume \(bot.name)"))
                            #if os(iOS)
                                .buttonStyle(.borderless)
                            #endif
                    }
                }
            }
            pausing.allItems
            if !pausing.pauses.busy.isEmpty {
                ProgressView().controlSize(.small)
            }
        } header: {
            Text("Pause")
        } footer: {
            VStack(alignment: .leading, spacing: 6) {
                if let reason = pausing.unavailable { Text(reason) }
                Text(PauseWording.explanation(advanced: advanced))
                Text(
                    "Once every Bot is paused, Pause Every Bot also stops new helpers from starting anywhere on the gateway, until you resume a Bot or the gateway restarts."
                )
            }
        }
        .environment(\.botPictures, model.pictures)
    }
}
