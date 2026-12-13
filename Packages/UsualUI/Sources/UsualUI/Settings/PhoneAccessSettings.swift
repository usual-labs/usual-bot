import HermesKit
import SwiftUI

/// Settings › Privacy on iPhone: the Bots that use this phone, and Turn Off for All. Each Bot's
/// switches are on its profile's Phone page.
struct PhoneAccessSettings: View {
    let phone: PhoneAccess
    /// Every Bot on this gateway, for their names.
    let bots: [Contact]

    @State private var confirmsOff = false

    var body: some View {
        Section {
            if sharing.isEmpty {
                Text("No Bot uses this iPhone.").foregroundStyle(Theme.secondaryInk)
            } else {
                ForEach(sharing, id: \.profile) { bot in
                    LabeledContent(bot.name, value: Self.summary(phone.choices(for: bot.profile)))
                }
                Button("Turn Off for All", role: .destructive) { confirmsOff = true }
                    .disabled(!phone.saving.isEmpty)
                    .confirmationDialog(
                        "Turn off phone access for every Bot?", isPresented: $confirmsOff, titleVisibility: .visible
                    ) {
                        Button("Turn Off for All", role: .destructive) { Task { await phone.turnOffAll() } }
                    }
            }
        } header: {
            Text("Phone Access")
        } footer: {
            Text("Turn it on for a Bot in its profile's Phone page.")
        }
    }

    /// The Bots with something on, by name; a Bot not listed (hidden, say) by its profile.
    private var sharing: [(profile: String, name: String)] {
        phone.profilesWithAccess
            .map { profile in
                (profile, bots.first { ($0.details?.profile ?? $0.id) == profile }?.name ?? profile)
            }
            .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// "Calendar, Location": what's on, by kind.
    static func summary(_ choices: PhoneChoices) -> String {
        PhoneKind.allCases.filter(choices.kinds.contains).map { kind in
            switch kind {
            case .calendar: String(localized: "Calendar")
            case .reminders: String(localized: "Reminders")
            case .contacts: String(localized: "Contacts")
            case .location: String(localized: "Location")
            }
        }
        .formatted(.list(type: .and, width: .narrow))
    }
}
