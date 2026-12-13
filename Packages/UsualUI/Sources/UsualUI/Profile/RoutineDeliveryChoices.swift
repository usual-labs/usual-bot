import HermesKit
import SwiftUI

/// "Send results to"'s choices: the Inbox where the Bot has one, its chat, past runs only, and the
/// messaging apps Hermes lists with a home channel to post in. A place set up in Hermes that isn't
/// among them stays offered as it is, so saving doesn't move it.
struct RoutineDeliveryChoices: View {
    let list: RoutineList
    /// Where the routine sends results now; `nil` for a new one.
    let original: RoutineDelivery?

    var body: some View {
        if list.offersInbox || original == .inbox {
            Text("Inbox").tag(RoutineDelivery.inbox)
        }
        Text("This chat").tag(RoutineDelivery.thisChat)
        Text("Past runs only").tag(RoutineDelivery.pastRunsOnly)
        ForEach(apps) { app in
            Text(app.name).tag(RoutineDelivery.elsewhere(app.id))
        }
        if let original, case .elsewhere(let raw) = original, !apps.contains(where: { $0.id == raw }) {
            Text("Keep sending to \(RoutineDelivery.places(raw, profile: list.profile))").tag(original)
        }
    }

    private var apps: [DeliveryTarget] { list.deliveryTargets.filter(\.hasHome) }
}
