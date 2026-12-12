import HermesKit
import SwiftUI

/// Once per gateway, after its first sign-in here: its Bots, the Simple or Advanced view until
/// you've picked one, and up to three things worth doing, the same rows as Settings › Gateway.
/// Start Chatting closes it, and Settings keeps the choice and the list. Other features add their
/// own rows to `WorthDoing`.
struct YoureInSheet: View {
    let model: AppModel
    let close: () -> Void
    /// Nobody has picked a view on this device yet. Read once, so picking doesn't hide the rows.
    @State private var asksView = UserDefaults.standard.object(forKey: AppPreferences.advancedViewKey) == nil

    private var bots: [Contact] {
        model.contacts.filter { $0.kind == .agent }
    }

    var body: some View {
        Form {
            Section {
                header
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
            }
            if asksView {
                Section {
                    ViewChoice()
                } header: {
                    Text("View")
                } footer: {
                    Text("You can change it in Settings › General.")
                }
            }
            worthDoing
        }
        .formStyle(.grouped)
        .thinScroller()
        .safeAreaInset(edge: .bottom) {
            Button(action: start) {
                Text("Start Chatting").frame(maxWidth: .infinity)
            }
            .buttonStyle(.inkGlassProminent)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
            .padding(.horizontal, 20)
            .padding(.bottom, 16)
        }
        .tint(Theme.ink)
        .task {
            if !model.checkup.hasChecked { await model.checkup.refresh() }
        }
    }

    private var header: some View {
        VStack(spacing: 12) {
            if !bots.isEmpty {
                HStack(spacing: -10) {
                    ForEach(bots.prefix(5)) { bot in
                        AgentAvatar(contact: bot, size: 52, showsStatus: false)
                            .overlay(Circle().strokeBorder(Theme.window, lineWidth: 2))
                    }
                }
                .accessibilityHidden(true)
            }
            Text("You're in")
                .scaledFont(size: 28, weight: .bold)
                .foregroundStyle(Theme.ink)
                .accessibilityAddTraits(.isHeader)
            if !model.contacts.isEmpty {
                Text("^[\(bots.count) Bot](inflect: true) on \(name)")
                    .foregroundStyle(Theme.secondaryInk)
            }
        }
        .multilineTextAlignment(.center)
        .padding(.top, 24)
    }

    @ViewBuilder private var worthDoing: some View {
        let rows = model.worthDoing.prefix(3)
        if !model.link.isOnline {
            Section {
                Text("Checks when you're back online.").foregroundStyle(Theme.secondaryInk)
            } header: {
                Text("Worth doing")
            }
        } else if !model.checkup.hasChecked {
            Section {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Checking Hermes…").foregroundStyle(Theme.secondaryInk)
                }
            }
        } else if !rows.isEmpty {
            Section {
                ForEach(rows) { WorthDoingRow(model: model, row: $0) }
            } header: {
                Text("Worth doing")
            }
        }
    }

    /// Keeps the view shown as the one picked, so the next gateway doesn't ask again.
    private func start() {
        if asksView {
            let defaults = UserDefaults.standard
            defaults.set(defaults.bool(forKey: AppPreferences.advancedViewKey), forKey: AppPreferences.advancedViewKey)
        }
        close()
    }

    private var name: String { model.activeGateway?.displayName ?? String(localized: "Hermes") }
}
