import Foundation

/// What the share extension left for the app (`SharedInbox`): an item the share sheet already
/// addressed is sent to that chat here (`deliverShared`); one without is put in the chat you
/// choose, for you to send. The share sheet's own list of Bots comes from here too.
extension AppModel {
    /// The item to choose a chat for: the oldest without one, once you're signed in.
    public var sharedItem: SharedItem? {
        isSignedIn && !shared.isPutOff ? shared.items.first { $0.target == nil } : nil
    }

    /// Reads what's waiting in the shared folder, and sends what already has a chat. Called when
    /// the share extension opens the app or signals it, and when the app comes to the front.
    public func lookForSharedItems() {
        shared.load()
        deliverShared()
    }

    /// Closed without choosing: it waits until the app next comes to the front.
    public func putOffShared() {
        shared.isPutOff = true
    }

    /// The Bots and rooms an item can go to: the sidebar's, in its order.
    public var shareTargets: [Contact] {
        sections.ordered(sidebarContacts)
    }

    /// Puts `item` in `contact`'s message box, after anything already typed there, with its files
    /// beside it, and opens the chat. Returns why it couldn't, leaving the item where it was.
    @discardableResult
    public func putShared(_ item: SharedItem, in contact: Contact) -> String? {
        if let problem = item.problem(sendingTo: contact) { return problem }
        let attachments: [Attachment]
        switch sharedAttachments(of: item) {
        case .success(let read): attachments = read
        case .failure(let missing): return missing.problem
        }
        if let text = item.text.nonBlank { appendToDraft(text, in: contact.id) }
        if !attachments.isEmpty { thread(for: contact).returnedAttachments += attachments }
        shared.remove(item)
        requestedContactID = contact.id
        return nil
    }

    /// Puts `text` in a chat's message box after anything already typed there, a blank line
    /// between them. Not again when the box already holds it: a second press of the same row.
    func appendToDraft(_ text: String, in id: Contact.ID) {
        let typed = drafts[id]
        guard !typed.contains(text) else { return }
        drafts[id] = typed.nonBlank == nil ? text : typed + "\n\n" + text
    }

    /// Deletes an item without putting it anywhere.
    public func discardShared(_ item: SharedItem) {
        shared.remove(item)
    }

    // MARK: - The share sheet's picker

    /// Writes the Bots and rooms of the gateway in use for the share sheet, the ones you message
    /// most first. Called after each roster read and each message you send.
    func publishShareTargets() {
        // Signing out empties the folder, and switching takes the list away (`leave`).
        guard isSignedIn, let gateway = gatewayList.activeAddress else { return }
        // Still restoring: the last list stays until there's one to replace it.
        let contacts = shareTargets
        guard !contacts.isEmpty else { return }
        let key = ShareTargets.key(for: gateway)
        shared.publish(
            ShareTargets(
                key: key, gateway: gateway, contacts: shareRanking(for: key).ordered(contacts),
                onlyTheAppReaches: reachesGatewayOnlyInApp && gateway.isTailnet, isDemo: isDemo))
    }

    /// You sent `id` a message, from anywhere in the app: it moves up the share sheet, and the
    /// system hears of it (`messageSent`) to suggest it there.
    func noteSent(to id: Contact.ID) {
        guard let gateway = gatewayList.activeAddress else { return }
        let key = ShareTargets.key(for: gateway)
        var ranking = shareRanking(for: key)
        ranking.record(id)
        defaults.set(try? JSONEncoder().encode(ranking), forKey: Self.rankingKey + key)
        publishShareTargets()
        // Suggestions only help where the share sheet can pick from the list, and the demo's
        // made-up Bots stay out of the system's.
        if shared.container != nil, !isDemo, let contact = sidebarContacts.first(where: { $0.id == id }) {
            messageSent?(contact, ShareTargets.conversationID(key: key, contactID: id))
        }
    }

    /// Signing out of `gateway`: its order and the system's suggestions for it go.
    func forgetShareRanking(for gateway: GatewayAddress) {
        let key = ShareTargets.key(for: gateway)
        defaults.removeObject(forKey: Self.rankingKey + key)
        shareSuggestionsForgotten?(key)
    }

    private func shareRanking(for key: String) -> ShareRanking {
        defaults.data(forKey: Self.rankingKey + key).flatMap { try? JSONDecoder().decode(ShareRanking.self, from: $0) }
            ?? ShareRanking()
    }

    static let rankingKey = "shareRanking."

    // MARK: - Sending what the share sheet addressed

    /// How long an item the app was opened for waits for its chat before it goes in the message
    /// box instead, and how long one sent to the app in the background (the Mac) waits.
    static let shownWait: TimeInterval = 20
    static let backgroundWait: TimeInterval = 120

    /// Sends each item the share sheet picked a chat for, once that chat can take it. One that
    /// can't be sent in time goes in its chat's message box, and one whose chat is gone goes to
    /// Send to, each with the app brought forward (`sharedNeedsYou`).
    func deliverShared(now: Date = .now) {
        // Not from an iPhone's background check-in, which is cut off before an upload would end.
        guard isSignedIn, isForeground, let gateway = gatewayList.activeAddress else { return }
        let key = ShareTargets.key(for: gateway)
        shared.load(askAgain: false)
        var waiting = false
        for item in shared.items {
            guard let target = item.target, !shared.delivering.contains(item.id) else { continue }
            guard target.gateway == key, let contact = sidebarContacts.first(where: { $0.id == target.contactID })
            else {
                returnToSendTo(
                    item,
                    String(
                        localized: "\(target.name) isn't on this gateway, so it wasn't sent. Pick a chat for it.")
                )
                continue
            }
            // Once: a later look mustn't take you back to it. `shows` stays, for the wait below.
            if target.shows, !shared.opened.contains(item.id) {
                shared.opened.insert(item.id)
                requestedContactID = contact.id
            }
            if deliver(item, to: contact) { continue }
            let limit = target.shows ? Self.shownWait : Self.backgroundWait
            let offline = !hasNetwork && target.shows
            if offline || now.timeIntervalSince(item.created) > limit || (isDemo && contact.kind != .agent) {
                putInBox(item, contact)
            } else {
                waiting = true
            }
        }
        guard waiting, shared.retry == nil else { return }
        shared.retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled, let self else { return }
            shared.retry = nil
            deliverShared()
        }
    }

    /// Starts sending `item` to `contact` if its chat can take it now, as the message box would.
    private func deliver(_ item: SharedItem, to contact: Contact) -> Bool {
        let attachments: [Attachment]
        switch sharedAttachments(of: item) {
        case .success(let read): attachments = read
        case .failure(let missing):
            returnToSendTo(item, missing.problem)
            return true
        }
        if contact.kind != .agent {
            guard let room = room(for: contact), room.canSend, attachments.isEmpty else { return false }
            room.send(item.text)
            shared.remove(item)
            return true
        }
        let thread = thread(for: contact)
        if thread.needsOpening { openThread(for: contact) }
        let running = thread.state.isRunning
        // Text while a reply runs waits in the queue; it mustn't steer the reply or answer a
        // question. While the chat reconnects it waits in the chat's outbox, which sends it later.
        let ready =
            attachments.isEmpty
            ? thread.canHold || (thread.canSend && (running ? thread.canQueue : thread.questionTheBoxAnswers == nil))
            : (running ? thread.takesAttachments : thread.canSendAttachments)
        guard ready else { return false }
        shared.delivering.insert(item.id)
        Task {
            var sent = true
            if !attachments.isEmpty {
                sent = await thread.send(item.text, attachments: attachments)
            } else if running, thread.canSend {
                thread.enqueue(item.text)
            } else {
                thread.send(item.text)
            }
            shared.delivering.remove(item.id)
            // A failed upload says why in the chat; the item goes in the message box to try again.
            if sent { shared.remove(item) } else { putInBox(item, contact) }
        }
        return true
    }

    /// Couldn't send it: it goes in the chat's message box for you to send, and the app comes forward.
    private func putInBox(_ item: SharedItem, _ contact: Contact) {
        var item = item
        item.target = nil
        guard putShared(item, in: contact) == nil else { return returnToSendTo(item, nil) }
        if contact.kind == .agent {
            thread(for: contact).state.addNotice(
                String(localized: "What you shared couldn't be sent yet, so it's in the message box."))
        }
        sharedNeedsYou?()
    }

    /// Its chat is gone: Send to asks for another.
    private func returnToSendTo(_ item: SharedItem, _ problem: String?) {
        var item = item
        item.target = nil
        if let problem { item.problems = (item.problems ?? []) + [problem] }
        shared.update(item)
        shared.isPutOff = false
        sharedNeedsYou?()
    }

    private struct MissingFile: Error {
        let name: String
        var problem: String { String(localized: "\(name) is no longer on this device.") }
    }

    private func sharedAttachments(of item: SharedItem) -> Result<[Attachment], MissingFile> {
        var attachments: [Attachment] = []
        for name in item.files {
            guard let url = shared.fileURL(name, of: item),
                let data = try? Data(contentsOf: url, options: .mappedIfSafe)
            else { return .failure(MissingFile(name: name)) }
            attachments.append(.converting(name: name, data: data))
        }
        return .success(attachments)
    }
}

extension ShareTargets {
    /// The key for `gateway`: the hash its cached files are named by.
    public static func key(for gateway: GatewayAddress) -> String {
        String(gateway.fileName.dropLast(".json".count))
    }
}
