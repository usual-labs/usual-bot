import HermesKit
import SwiftUI

/// The Grok Bots are here: their routines wait, paused, until you turn them on, and what couldn't
/// come over goes to the main Bot to rebuild.
struct BringOverArrivalSheet: View {
    let model: AppModel
    let arrival: BringOverArrival
    /// Seen, and what to do once the sheet has gone.
    let done: (Next) -> Void

    /// What comes after the sheet.
    enum Next {
        case nothing
        case open(Contact.ID)
        /// Ask Hermes, with this request.
        case askHermes(String)
    }

    @State private var turnedOn = false

    var body: some View {
        let moving = arrival.moving
        let first = arrival.bots.first
        SheetForm(
            title: Text("\(arrival.names) are here"), cancel: { done(.nothing) },
            action: first.map { bot in SheetAction(title: "Open \(bot.name)") { done(.open(bot.id)) } }
        ) {
            Form {
                Section {
                    avatars
                        .frame(maxWidth: .infinity)
                        .listRowBackground(Color.clear)
                } footer: {
                    Text(
                        "With ^[\(moving.notes) note](inflect: true), ^[\(moving.skills) skill](inflect: true) and ^[\(moving.routines) routine](inflect: true)."
                    )
                    .frame(maxWidth: .infinity)
                    .multilineTextAlignment(.center)
                }
                Section {
                    routinesRow
                    if !moving.leftBehind.isEmpty { leftBehindRow(moving) }
                }
                ForEach(arrival.bots) { bot in
                    if let refused = model.routines(for: bot).problem {
                        Section { Text(refused).foregroundStyle(Theme.danger) }
                    }
                }
            }
        }
        .task { await model.loadRoutines(of: arrival.bots) }
        #if os(macOS)
            .zoomedFrame(width: 440, height: 480)
        #endif
    }

    private var avatars: some View {
        HStack(spacing: -10) {
            ForEach(arrival.bots.prefix(4)) { bot in
                AgentAvatar(contact: bot.with(activity: .idle), size: 56, showsStatus: false)
                    .overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
            }
        }
        .environment(\.botPictures, model.pictures)
        .accessibilityHidden(true)
    }

    @ViewBuilder private var routinesRow: some View {
        let paused = model.pausedRoutines(of: arrival.bots).count
        if turnedOn {
            BringOverCountRow(
                icon: "checkmark.circle", title: Text("Routines are on"), detail: Text("They run here now"))
        } else if paused > 0 {
            HStack {
                BringOverCountRow(
                    icon: "clock.arrow.circlepath",
                    title: paused == 1 ? Text("1 routine is paused") : Text("\(paused) routines are paused"),
                    detail: Text("Turn them on once Grok Bot's are off"))
                Spacer(minLength: 8)
                Button("Turn On") {
                    model.turnOnRoutines(of: arrival.bots)
                    turnedOn = true
                }
                .buttonStyle(.clickable(.bordered))
                .controlSize(.small)
                .disabled(model.pausingUnavailable != nil)
                .accessibilityHint(Text("Turns on the routines that came over"))
            }
        }
    }

    private func leftBehindRow(_ moving: BringingOver) -> some View {
        HStack {
            BringOverCountRow(
                icon: "arrow.left.arrow.right",
                title: Text("\(moving.leftBehind.count) couldn't come over"),
                detail: Text(moving.leftBehindLine))
            Spacer(minLength: 8)
            Button("Ask Hermes") {
                done(.askHermes(BringOverMessage.rebuildLeftBehind(bots: moving.bots, leftBehind: moving.leftBehind)))
            }
            .buttonStyle(.clickable(.bordered))
            .controlSize(.small)
            .accessibilityHint(Text("Writes a message for your main Bot to rebuild them here"))
        }
    }
}
