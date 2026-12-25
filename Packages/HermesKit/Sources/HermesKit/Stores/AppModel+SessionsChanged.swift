import Foundation

/// What a `sessions.changed` names. Hermes 1.0 names each profile that moved and the chats in it
/// (`changes`); before 1.0 it sends `{}`, and 1.0 says `full_refresh` when it can't tell which
/// chats moved. Both of those mean anything may have changed.
struct SessionsChange: Equatable {
    struct Profile: Equatable {
        /// Chats changed or deleted.
        var sessionIDs: Set<String> = []
        /// Chats were made, deleted or moved, or which ones changed isn't known.
        var reshaped = false
    }

    /// By profile name; `nil` when anything may have changed.
    let profiles: [String: Profile]?

    init(_ payload: JSONValue) {
        let changes = CanonicalProtocol.rows(payload["changes"])
        guard payload["full_refresh"]?.boolValue != true, !changes.isEmpty else {
            profiles = nil
            return
        }
        var profiles: [String: Profile] = [:]
        for change in changes {
            guard let name = change["profile"]?.stringValue else {
                self.profiles = nil
                return
            }
            var profile = profiles[name] ?? Profile()
            let ids = CanonicalProtocol.rows(change["session_ids"]) + CanonicalProtocol.rows(change["deleted_ids"])
            profile.sessionIDs.formUnion(ids.compactMap(\.stringValue))
            profile.reshaped =
                profile.reshaped || change["full_refresh"]?.boolValue == true
                || change["tree_changed"]?.boolValue == true
            profiles[name] = profile
        }
        self.profiles = profiles
    }

    /// What to read again.
    struct Reads: Equatable {
        /// Bot Chats whose read time may have moved.
        var chats: Set<Contact.ID> = []
        /// The roster, which shows each Bot Chat's newest message.
        var roster = false
        /// The Inbox, which lists a Bot's other chats: routines' results.
        var inbox = false
        /// The Bots whose Inbox this change named. Empty when `inbox` is false.
        var inboxProfiles: Set<String> = []
    }

    /// What this change means for `bots`; `nil` when anything may have changed.
    func reads(bots: [Contact]) -> Reads? {
        guard let profiles else { return nil }
        var reads = Reads()
        for (name, change) in profiles {
            let mine = bots.filter { ($0.details?.profile ?? $0.id) == name }
            let chatIDs = Set(mine.compactMap(\.chatID))
            // Chats made or deleted, or a Bot whose Bot Chat this app doesn't know yet.
            if change.reshaped || chatIDs.isEmpty {
                reads.chats.formUnion(mine.map(\.id))
                reads.roster = true
                reads.inbox = true
                reads.inboxProfiles.insert(name)
                continue
            }
            let changedChats = change.sessionIDs.intersection(chatIDs)
            reads.chats.formUnion(mine.filter { $0.chatID.map(changedChats.contains) == true }.map(\.id))
            reads.roster = reads.roster || !changedChats.isEmpty
            if !change.sessionIDs.subtracting(chatIDs).isEmpty {
                reads.inbox = true
                reads.inboxProfiles.insert(name)
            }
        }
        return reads
    }
}

extension AppModel {
    /// Where each open chat left off, the one on screen first, for the next link's `client.hello`.
    var replayCursors: [ReplayCursor] {
        let visible = visibleContactID.flatMap { threads[$0]?.replayCursor }
        let others = threads.filter { $0.key != visibleContactID }.values.compactMap(\.replayCursor)
        return (visible.map { [$0] } ?? []) + others
    }

    /// A chat changed elsewhere, perhaps read there. Where Hermes names the chats, only what shows
    /// them is read again (`SessionsChange.reads`); otherwise everything, as before Hermes 1.0.
    func sessionsChanged(_ payload: JSONValue) {
        let reads = SessionsChange(payload).reads(bots: (contacts + hiddenBots).filter { $0.kind == .agent })
        guard let reads else {
            readSync.somethingChanged()
            readRosterSoon()
            // A result filed, or read on another device. Older Hermes names no profile.
            refreshInboxSoon()
            return
        }
        Trace.event("sessions.changed", "chats=\(reads.chats.count) roster=\(reads.roster) inbox=\(reads.inbox)")
        if !reads.chats.isEmpty { readSync.somethingChanged(in: reads.chats) }
        if reads.roster { readRosterSoon() }
        if reads.inbox { refreshInboxSoon(profiles: reads.inboxProfiles) }
    }
}
