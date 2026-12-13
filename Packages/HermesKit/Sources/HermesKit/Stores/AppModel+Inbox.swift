import Foundation

extension AppModel {
    /// The Inbox on the gateway's calls, telling of each new result.
    func makeInbox(_ backend: any InboxBackend) -> RoutineInbox {
        let inbox = RoutineInbox(backend: backend)
        inbox.announce = { [weak self] in self?.inboxResultArrived($0) }
        return inbox
    }

    /// Reads every Bot's Inbox now, and says which Bots have one.
    public func refreshInbox() async {
        guard auth != nil || isDemo else { return }
        inboxReadAt = .now
        let groups = routineGroups
        await inbox.refresh(profiles: groups.map(\.list.profile))
        for group in groups { group.list.offersInbox = inbox.profiles.contains(group.list.profile) }
    }

    /// Reads the Inbox in a moment: a run's end moves its session several times in a row, and one
    /// read after them is enough.
    func refreshInboxSoon(after delay: Duration = .milliseconds(1500)) {
        guard inboxRead == nil else { return }
        inboxRead = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard let self, !Task.isCancelled else { return }
            inboxRead = nil
            await refreshInbox()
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
        var alert = AgentAlert(
            id: "inbox-\(result.id)", kind: .routineResult, subtitle: result.routineName, preview: result.line)
        alert.inboxResult = result.id
        agentAlerted?(contact, alert)
    }
}
