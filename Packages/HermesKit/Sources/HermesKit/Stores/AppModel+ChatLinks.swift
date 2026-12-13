import Foundation

/// A message a copied link asks to show, once its chat is open. Each request is new, so opening
/// the same link twice shows the message twice.
public struct MessageRequest: Equatable, Sendable {
    public let id = UUID()
    public let chat: Contact.ID
    public let message: MessageRef
}

/// Copy Link and the links it makes (`ChatLink`), and chats in Mac windows of their own.
extension AppModel {
    /// The link to `chat`, or to `item` in it, on the gateway in use. `nil` for an item a link
    /// can't name (`MessageRef`).
    public func link(to chat: Contact.ID, message item: TranscriptItem? = nil) -> URL? {
        let message = item.flatMap(MessageRef.init)
        guard item == nil || message != nil else { return nil }
        let gateway = activeGateway?.address ?? auth?.gateway
        return ChatLink(chat: chat, message: message, gateway: gateway?.linkTag).url
    }

    /// Opens a copied link: its chat on its own gateway, switching to that gateway when it's
    /// another one signed in here, then the message (`requestedMessage`).
    func open(_ link: ChatLink) {
        linkNotice = nil
        if let tag = link.gateway, let active = activeGateway, active.address.linkTag != tag {
            if let other = gateways.first(where: { $0.address.linkTag == tag }) {
                switchTo(other.id)
            } else if gateways.count > 1, !lists(link.chat) {
                linkNotice = String(localized: "That link is for a gateway that isn't added on this device.")
                return
            }
            // No tag matches, but the gateway in use may be the same one reached at another address
            // (`localhost` here, a tailnet address on the device that copied it): the chat is
            // tried here when there's one gateway, or when this one lists the chat.
        }
        let id = currentID(for: link.chat)
        requestedContactID = id
        requestedMessage = link.message.map { MessageRequest(chat: id, message: $0) }
    }

    /// The linked message's item, if its chat or room holds it already.
    public func loadedItem(for request: MessageRequest) -> TranscriptItem.ID? {
        guard let contact = contacts.first(where: { $0.id == request.chat }) else { return nil }
        if let room = room(for: contact) { return request.message.itemID(in: room.state.items) }
        guard contact.kind == .agent, let thread = threads[contact.id] else { return nil }
        return request.message.itemID(in: thread.state.items)
    }

    /// Where a linked message is in its chat or room, loading the chat first when it isn't there yet.
    public func locate(_ request: MessageRequest) async -> MessageLocation {
        let gone = MessageLocation.unavailable(String(localized: "That message is no longer here."))
        let offline = MessageLocation.unavailable(
            String(localized: "Usual Bot isn't connected to the gateway, so it can't load this message yet."))
        let deadline = ContinuousClock.now + .seconds(30)
        // Opened before this device has listed the gateway's chats: they come with the first roster.
        while contacts.isEmpty {
            if case .offline = link { return offline }
            guard ContinuousClock.now < deadline, (try? await Task.sleep(for: .milliseconds(200))) != nil else {
                break
            }
        }
        guard let contact = contacts.first(where: { $0.id == request.chat }) else {
            return .unavailable(String(localized: "That chat is no longer on the gateway."))
        }
        if case .room = contact.kind {
            guard let room = room(for: contact) else { return gone }
            // Rooms read their whole log as they load.
            while room.phase == .loading {
                if case .offline = link { return offline }
                guard ContinuousClock.now < deadline,
                    (try? await Task.sleep(for: .milliseconds(200))) != nil
                else { return gone }
            }
            if case .failed(let problem) = room.phase { return .unavailable(problem) }
            return request.message.itemID(in: room.state.items).map(MessageLocation.item) ?? gone
        }
        let thread = thread(for: contact)
        if let item = request.message.itemID(in: thread.state.items) { return .item(item) }
        #if DEBUG
            // The demo never attaches: what it holds, after its long chats' history, is all there is.
            if isDemo {
                await thread.loadDemoHistory()
                return request.message.itemID(in: thread.state.items).map(MessageLocation.item) ?? gone
            }
        #endif
        if let reason = await loadFullHistory(of: contact) { return .unavailable(reason) }
        return request.message.itemID(in: thread.state.items).map(MessageLocation.item) ?? gone
    }

    /// Whether the gateway in use lists `chat`, as a chat or a hidden Bot.
    func lists(_ chat: Contact.ID) -> Bool {
        let id = currentID(for: chat)
        return contacts.contains { $0.id == id } || hiddenBots.contains { $0.id == id }
    }

    /// A chat window is in front (`isKey`), or no longer; the push plugin hears its chat then.
    public func setKeyWindow(_ isKey: Bool, window: String) {
        if isKey {
            keyChatWindow = window
        } else if keyChatWindow == window {
            keyChatWindow = nil
        } else {
            return
        }
        reportFocus()
    }

    /// A Mac window of its own (`window`) shows `chat` while you're at the app, or nothing (`nil`).
    public func windowShows(_ chat: Contact.ID?, window: String) {
        if let chat { windowChats[window] = chat } else { windowChats[window] = nil }
    }

    /// Whether you're reading `chat` right now: it's on screen, in the main window or one of its
    /// own, and you're at the app.
    public func isReading(_ chat: Contact.ID) -> Bool {
        isFocused && (visibleContactID == chat || windowChats.values.contains(chat))
    }
}
