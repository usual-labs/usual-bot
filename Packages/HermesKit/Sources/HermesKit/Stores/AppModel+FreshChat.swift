import Foundation

/// Starting a Bot Chat over (`ChatThread+FreshChat.swift`): the gateway's side, and what this
/// device keeps by the chat that has to follow it to the new one.
extension AppModel {
    func wireFreshChat(of thread: ChatThread, id: Contact.ID) {
        thread.earlierChats = drafts[earlier: id]
        thread.retireChat = { [weak self, weak thread] storedID in
            guard let self else { throw GatewayError.disconnected }
            #if DEBUG
                if self.isDemo {
                    DemoEarlierChats.keep(thread?.state.items ?? [], as: storedID)
                    return
                }
            #endif
            try await self.retire(chat: storedID, profile: self.profile(of: id))
        }
        thread.chatRetired = { [weak self] earlier, closing in
            self?.chatStartedOver(id, from: earlier, closing: closing)
        }
        thread.readEarlier = { [weak self] earlier in
            guard let self else { throw GatewayError.disconnected }
            #if DEBUG
                if self.isDemo { return EarlierTranscript(items: DemoEarlierChats.kept[earlier.id] ?? []) }
            #endif
            return try await self.transcript(of: earlier, profile: self.profile(of: id))
        }
    }

    /// The profile a Bot's chats live in.
    private func profile(of id: Contact.ID) -> String {
        (contacts + hiddenBots).first { $0.id == id }?.details?.profile ?? id
    }

    /// The chat with `id` started over: the device keeps the earlier one, lets go of what pointed
    /// into it, and opens the Bot's new chat. Its draft, snooze and notification level are the
    /// Bot's, so they stay; pins were of the earlier chat's messages, so they go.
    private func chatStartedOver(_ id: Contact.ID, from earlier: EarlierChat, closing: Task<Void, Never>?) {
        var kept = drafts[earlier: id]
        if !kept.contains(where: { $0.id == earlier.id }) { kept.insert(earlier, at: 0) }
        drafts[earlier: id] = kept
        drafts[pins: id] = []
        guard !isDemo, let thread = threads[id] else { return }
        if let index = contacts.firstIndex(where: { $0.id == id }) { contacts[index].chatID = nil }
        thread.released = closing
        if let contact = contacts.first(where: { $0.id == id }) { openThread(for: contact) }
        publishShareTargets()
    }

    /// A chat that started over knows its new stored ID before the roster does: the read state,
    /// search and the share sheet use it from now.
    func adoptChatID(_ storedID: String, of id: Contact.ID) {
        if drafts[earlier: id].contains(where: { $0.id == storedID }) {
            keptSameChat(storedID, of: id)
            return
        }
        guard let index = contacts.firstIndex(where: { $0.id == id }), contacts[index].chatID == nil else { return }
        contacts[index].chatID = storedID
        publishShareTargets()
    }

    /// The gateway opened the chat it was asked to retire: a Hermes whose archive doesn't free the
    /// name "Bot Chat" finds it again by title. It's the Bot's chat still, so it's no earlier chat,
    /// it's taken out of the archive, and the chat says why nothing changed.
    private func keptSameChat(_ storedID: String, of id: Contact.ID) {
        drafts[earlier: id] = drafts[earlier: id].filter { $0.id != storedID }
        guard let thread = threads[id] else { return }
        thread.earlierChats = thread.earlierChats.filter { $0.id != storedID }
        // After the attach that called this has put the transcript in place.
        Task { [weak self, weak thread] in
            thread?.state.addNotice(
                String(localized: "This gateway kept the same chat. Update Hermes to start a new one."))
            guard let self else { return }
            try? await self.retire(chat: storedID, profile: self.profile(of: id), archived: false)
        }
    }

    /// The roster can still name a chat this device just retired, read before the archive landed.
    /// Opening it by that ID would attach the old chat again, so it's taken as no chat yet, or as
    /// the one the chat now has open.
    func withoutRetiredChats(_ contacts: [Contact]) -> [Contact] {
        contacts.map { contact in
            guard let chatID = contact.chatID, drafts[earlier: contact.id].contains(where: { $0.id == chatID }) else {
                return contact
            }
            var contact = contact
            let open = threads[contact.id]?.storedSessionID
            contact.chatID = open == chatID ? nil : open
            return contact
        }
    }

    // MARK: - The gateway

    /// Archives the stored chat, as the official Desktop's Archive does (`PATCH /api/sessions/{id}`):
    /// Hermes then frees the name "Bot Chat", so the next open creates a new one. A write elsewhere
    /// can move the revision in between; that one is tried once more.
    private func retire(chat storedID: String, profile: String, archived: Bool = true) async throws {
        guard let auth else { throw GatewayError.disconnected }
        let path = "/api/sessions/\(Self.escapeComponent(storedID))"
        for attempt in 0..<2 {
            let snapshot = try await auth.json(
                RevisionSnapshot.self,
                path: path + "/mutation-snapshot?profile=\(Self.escapeComponent(profile))")
            let archive = Archive(
                archived: archived, requestId: UUID().uuidString.lowercased(),
                expectedRevision: snapshot.runtimeRevision, profile: profile)
            do {
                _ = try await auth.json(JSONValue.self, path: path, method: "PATCH", body: archive)
                return
            } catch GatewayError.http(status: 409, "revision_conflict") where attempt == 0 {
                continue
            } catch GatewayError.http(let status, _) where [400, 404, 405, 422].contains(status) {
                throw FreshChatError.unsupported
            }
        }
    }

    /// An earlier chat's newest messages, read without attaching to it.
    private func transcript(of earlier: EarlierChat, profile: String) async throws -> EarlierTranscript {
        guard let auth else { throw GatewayError.disconnected }
        let limit = EarlierTranscript.pageLimit
        let page = try await auth.json(
            JSONValue.self,
            path: "/api/sessions/\(Self.escapeComponent(earlier.id))/messages?profile=\(Self.escapeComponent(profile))"
                + "&order=latest&limit=\(limit)&inline_images=false")
        guard case .array(let rows) = page["messages"] else { throw GatewayError.invalidResponse }
        // The newest page; put in the order they were written, whichever way the gateway sent them.
        let history = rows.compactMap(HistoryMessage.init(storedRow:))
            .enumerated()
            .sorted { ($0.element.timestamp ?? 0, $0.offset) < ($1.element.timestamp ?? 0, $1.offset) }
            .map(\.element)
        return EarlierTranscript(
            items: ThreadState(history: history, running: false).items, isCut: rows.count >= limit)
    }

    private static func escapeComponent(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: .urlUnreservedCharacters) ?? text
    }

    private struct RevisionSnapshot: Decodable, Sendable {
        let runtimeRevision: Int
    }

    private struct Archive: Encodable, Sendable {
        let archived: Bool
        let requestId: String
        let expectedRevision: Int
        let profile: String
    }
}

/// Why a chat couldn't start over, in words.
public enum FreshChatError: LocalizedError, Equatable {
    /// The gateway doesn't take an archive through its sessions route.
    case unsupported

    public var errorDescription: String? {
        switch self {
        case .unsupported: String(localized: "This gateway can't start a new chat. Update Hermes, then try again.")
        }
    }
}

#if DEBUG
    /// The demo's earlier chats, by ID: what each chat showed when it started over.
    @MainActor
    enum DemoEarlierChats {
        static var kept: [String: [TranscriptItem]] = [:]

        static func keep(_ items: [TranscriptItem], as id: String) {
            kept[id] = items
        }
    }
#endif
