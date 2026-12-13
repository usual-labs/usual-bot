#if os(iOS)
    import ActivityKit
    import Foundation
    import HermesKit
    import Observation
    import UsualUI

    /// Live Activities for replies you sent (`ReplyActivityAttributes`). One starts when a reply
    /// begins in the Bot Chat on screen, which is a message you just sent, and follows it while
    /// the app runs: working, waiting on you, then replied or stopped. Rooms have none: a room's
    /// members reply on hidden sessions, several at once. Once the app lets go of the gateway it
    /// can't follow any more, so each ends saying to open the app; a notification brings the reply.
    @MainActor
    final class ReplyActivities {
        private typealias Phase = ReplyActivityAttributes.ContentState.Phase

        private let model: AppModel
        private var activities: [Contact.ID: Activity<ReplyActivityAttributes>] = [:]
        private var phases: [Contact.ID: Phase] = [:]
        /// Stopped from the Live Activity, so it ends as stopped rather than replied.
        private var stopping: Set<Contact.ID> = []
        /// The chat on screen and whether its reply ran when last looked at: an activity starts
        /// only when one begins, not for a chat opened mid-reply.
        private var visible: (id: Contact.ID, running: Bool)?
        private var isForeground = true
        private var pending: Task<Void, Never>?
        private var refresh: Task<Void, Never>?

        /// A Live Activity counts as out of date this long after its last update, so one the app
        /// didn't get to end (it was stopped) says so instead of working for hours.
        private static let staleAfter: TimeInterval = 120
        /// How long a finished one stays on the Lock Screen.
        private static let keepFinished: TimeInterval = 10 * 60

        init(model: AppModel) {
            self.model = model
            // What a previous run left: nothing follows those now.
            for found in Activity<ReplyActivityAttributes>.activities {
                // `Activity` isn't Sendable; ActivityKit's own methods are safe from any actor.
                nonisolated(unsafe) let activity = found
                Task { await activity.end(nil, dismissalPolicy: .immediate) }
            }
            StopReplyIntent.handler = { [weak self] id in self?.stop(id) }
            look()
        }

        func sceneChanged(foreground: Bool) {
            isForeground = foreground
            look()
        }

        /// The app has let go of the gateway: nothing will update these again.
        /// Replies that finished meanwhile end as replied or stopped first: the last change may not
        /// have been looked at yet, as `scheduleLook` waits a moment.
        func letGo() {
            follow()
            for id in activities.keys { end(id, as: .unfollowed) }
        }

        // MARK: - Watching

        private func look() {
            withObservationTracking {
                follow()
            } onChange: { [weak self] in
                Task { @MainActor in self?.scheduleLook() }
            }
        }

        /// Changes come in bursts while a reply streams.
        private func scheduleLook() {
            guard pending == nil else { return }
            pending = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(300))
                guard let self, !Task.isCancelled else { return }
                self.pending = nil
                self.look()
            }
        }

        private func follow() {
            if let id = model.visibleContactID, let contact = agent(id) {
                let running = model.thread(for: contact).sidebar.isRunning
                let wasRunning = visible?.id == id ? visible?.running : running
                if running, wasRunning == false, isForeground, activities[id] == nil { begin(contact) }
                visible = (id, running)
            } else {
                visible = nil
            }
            for id in Array(activities.keys) {
                guard let contact = agent(id) else {
                    end(id, as: .unfollowed)
                    continue
                }
                let thread = model.thread(for: contact)
                if thread.sidebar.isRunning {
                    update(id, to: thread.activity == .needsYou ? .needsYou : .working)
                } else {
                    end(id, as: stopping.contains(id) ? .stopped : .replied)
                }
            }
        }

        private func agent(_ id: Contact.ID) -> Contact? {
            model.contacts.first { $0.id == id && $0.kind == .agent }
        }

        // MARK: - Activities

        private func begin(_ contact: Contact) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
            let attributes = ReplyActivityAttributes(
                contactID: contact.id, name: contact.name, tint: contact.tintHex, started: .now)
            do {
                activities[contact.id] = try Activity.request(
                    attributes: attributes, content: content(.working), pushType: nil)
                phases[contact.id] = .working
                keepFresh()
            } catch {
                Trace.event("live_activity.refused", "reason=\(Trace.reason(error))")
            }
        }

        private func update(_ id: Contact.ID, to phase: Phase) {
            guard let found = activities[id], phases[id] != phase else { return }
            phases[id] = phase
            let content = content(phase)
            nonisolated(unsafe) let activity = found
            Task { await activity.update(content) }
        }

        private func end(_ id: Contact.ID, as phase: Phase) {
            guard let found = activities.removeValue(forKey: id) else { return }
            nonisolated(unsafe) let activity = found
            phases[id] = nil
            stopping.remove(id)
            // Seen in the chat already: nothing to keep.
            let seen = isForeground && model.visibleContactID == id && phase != .unfollowed
            let content = content(phase)
            Task {
                await activity.end(
                    content, dismissalPolicy: seen ? .immediate : .after(.now + Self.keepFinished))
            }
            if activities.isEmpty {
                refresh?.cancel()
                refresh = nil
            }
        }

        private func content(_ phase: Phase) -> ActivityContent<ReplyActivityAttributes.ContentState> {
            let finished = phase != .working && phase != .needsYou
            return ActivityContent(
                state: .init(phase: phase), staleDate: finished ? nil : .now + Self.staleAfter)
        }

        /// Pushes the stale date on while a reply runs without changing.
        private func keepFresh() {
            guard refresh == nil else { return }
            refresh = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(Self.staleAfter / 2))
                    guard let self, !Task.isCancelled else { return }
                    for (id, found) in self.activities {
                        guard let phase = self.phases[id] else { continue }
                        let content = self.content(phase)
                        nonisolated(unsafe) let activity = found
                        await activity.update(content)
                    }
                }
            }
        }

        private func stop(_ id: Contact.ID) {
            guard activities[id] != nil, let contact = agent(id) else { return }
            stopping.insert(id)
            model.thread(for: contact).stop()
        }
    }
#endif
