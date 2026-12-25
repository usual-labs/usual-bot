import Foundation

extension AppModel {
    /// The Inbox on the gateway's calls, telling of each new result.
    func makeInbox(_ backend: any InboxBackend) -> RoutineInbox {
        let inbox = RoutineInbox(backend: backend)
        inbox.announce = { [weak self] in self?.inboxResultArrived($0) }
        return inbox
    }

    /// Reads every Bot's Inbox now, and says which Bots have one. First load, a reconnect and a
    /// pull to refresh take this path: anything may have changed while the app wasn't listening.
    public func refreshInbox() async {
        await refreshInbox(profiles: nil)
    }

    /// Reads the named Bots' Inboxes, or every Bot's when `profiles` is `nil`.
    func refreshInbox(profiles named: Set<String>?) async {
        guard auth != nil || isDemo else { return }
        // A partial read mustn't postpone the minute's full read: a Bot the events didn't name
        // could otherwise stay stale while another Bot is busy.
        if named == nil { inboxReadAt = .now }
        let groups = routineGroups
        let wanted: [String]
        if let named {
            // Only Bots already in the roster: a profile not listed yet waits for a full read.
            wanted = groups.map(\.list.profile).filter { named.contains($0) }
            guard !wanted.isEmpty else { return }
        } else {
            wanted = groups.map(\.list.profile)
        }
        await inbox.refresh(profiles: wanted, full: named == nil)
        for group in groups { group.list.offersInbox = inbox.profiles.contains(group.list.profile) }
    }

    /// Reads the Inbox in a moment: a run's end moves its session several times in a row, and one
    /// read after them is enough. `profiles` is the Bots a change named; `nil` reads every Bot.
    /// Changes that arrive while the read waits join that one read.
    func refreshInboxSoon(after delay: Duration = .milliseconds(1500), profiles: Set<String>? = nil) {
        if inboxRead != nil {
            if profiles == nil {
                inboxSoonProfiles = nil
            } else if let named = profiles, var pending = inboxSoonProfiles {
                pending.formUnion(named)
                inboxSoonProfiles = pending
            }
            return
        }
        inboxSoonProfiles = profiles
        inboxRead = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard let self, !Task.isCancelled else { return }
            let named = inboxSoonProfiles
            inboxSoonProfiles = nil
            inboxRead = nil
            await refreshInbox(profiles: named)
        }
    }

    /// With each roster read: every minute, for a gateway that doesn't say when sessions change.
    /// Every ten on a gateway without an Inbox, in case it's updated.
    func readInboxIfDue(now: ContinuousClock.Instant = .now) {
        let interval: Duration = inbox.phase == .ready && !inbox.isAvailable ? .seconds(600) : .seconds(60)
        if let inboxReadAt, now - inboxReadAt < interval { return }
        refreshInboxSoon(after: .zero)
    }

    /// A routine's result landed in the Inbox while the app was connected. The plugin doesn't push
    /// routines' sessions, so this device says it.
    private func inboxResultArrived(_ result: InboxResult) {
        guard
            let contact = (contacts + hiddenBots).first(where: {
                $0.kind == .agent && ($0.details?.profile ?? $0.id) == result.profile
            })
        else { return }
        let preview =
            result.running || result.preview.isEmpty ? result.line : AgentAlert.banner(result.preview)
        var alert = AgentAlert(
            id: "inbox-\(result.id)", kind: .routineResult, subtitle: result.routineName, preview: preview)
        alert.inboxResult = result.id
        agentAlerted?(contact, alert)
    }

    /// A tapped Inbox-result notification: the Mac opens the Inbox; iPhone opens the Bot's chat.
    public func openRoutineResultNotification(from contact: Contact.ID) {
        #if os(iOS)
            requestedInbox = false
            requestedContactID = contact
        #else
            requestedInbox = true
        #endif
    }
}
