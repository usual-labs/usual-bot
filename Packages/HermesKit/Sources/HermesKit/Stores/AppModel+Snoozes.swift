import Foundation
import Observation

extension AppModel {
    /// Wakes a snoozed chat as soon as it needs you, whether or not an alert said so: none comes
    /// for a chat on screen, or for a computer ask. Watches the snoozed chats' activity, and the
    /// roster and snoozes, which say which chats those are; each change looks again.
    func watchSnoozes() {
        let due = withObservationTracking {
            snoozedNeedingYou()
        } onChange: { [weak self] in
            Task { @MainActor in self?.watchSnoozes() }
        }
        // Waking changes the snoozes, which looks once more and finds nothing.
        for id in due { snoozes.wake(id) }
    }

    private func snoozedNeedingYou() -> [Contact.ID] {
        _ = contacts.count
        return snoozes.until.keys.filter { id in
            (threads[id]?.activity ?? rooms[id]?.activity) == .needsYou
        }
    }
}
