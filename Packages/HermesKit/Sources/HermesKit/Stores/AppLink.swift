import Foundation

/// What a `usualbot://` link asks for. Notifications, quick actions on the app icon and links you
/// make yourself all come through here; the formats are in the user guide.
///
/// No link sends anything: text a link carries goes into the message box, for you to read and send.
public enum AppLink: Equatable, Sendable {
    /// `usualbot://chat/<id>`, or `usualbot://chat/<id>?text=…`: opens a chat or room, with the text
    /// in its message box.
    case chat(Contact.ID, text: String?)
    /// `usualbot://chat/<id>?gateway=…&row=…`: a link copied from a chat or a message
    /// (`ChatLink`). Opens it on its gateway, and shows the message.
    case copied(ChatLink)
    /// `usualbot://new`: choose who to write to.
    case newMessage
    /// `usualbot://waiting`: "Waiting on you", the list of what every chat waits on you for.
    case waiting
    /// `usualbot://share`: the share extension left something in the shared folder.
    case share
    /// `usualbot://setup?address=<url>&name=<name>`: add a gateway, after asking (`GatewaySetup`).
    /// What a setup code holds; the app checks the address before offering it.
    case setup(address: String, name: String?)

    /// The most a link may put in a message box. A link is easy to make, and the box isn't meant
    /// to take a document from one.
    static let textLimit = 10_000

    /// Reads `url`, which comes as `usualbot://` or as the build's own scheme (`ownScheme`), so a
    /// development build's share extension opens that build and not the released app.
    public init?(_ url: URL, ownScheme: String? = nil) {
        guard let scheme = url.scheme?.lowercased(), scheme == "usualbot" || scheme == ownScheme else { return nil }
        switch url.host()?.lowercased() {
        case "share":
            self = .share
        case "new":
            self = .newMessage
        case "waiting":
            self = .waiting
        case "chat":
            // Only the shared scheme names chats: the build's own carries the share extension's alone.
            guard scheme == "usualbot", url.pathComponents.count == 2 else { return nil }
            let id = url.pathComponents[1]
            guard !id.isEmpty else { return nil }
            let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            if let copied = ChatLink(chat: id, query: query) {
                self = .copied(copied)
                return
            }
            let text = query.first { $0.name == "text" }?.value
            self = .chat(id, text: text.flatMap(Self.prefill))
        case "setup":
            guard scheme == "usualbot" else { return nil }
            let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
            guard let address = items.first(where: { $0.name == "address" })?.value else { return nil }
            self = .setup(address: address, name: items.first { $0.name == "name" }?.value)
        default:
            return nil
        }
    }

    /// The link that opens `id`, with `text` in its message box when there is any.
    public static func url(chat id: Contact.ID, text: String? = nil) -> URL? {
        var parts = URLComponents()
        parts.scheme = "usualbot"
        parts.host = "chat"
        parts.path = "/" + id
        if let text = text?.nonBlank { parts.queryItems = [URLQueryItem(name: "text", value: text)] }
        return parts.url
    }

    /// Text worth putting in a box: not blank, and cut at `textLimit`.
    private static func prefill(_ text: String) -> String? {
        guard text.nonBlank != nil else { return nil }
        return text.count > textLimit ? String(text.prefix(textLimit)) : text
    }
}

extension AppModel {
    /// Opens what a `usualbot://` link names. See `AppLink`.
    public func open(_ url: URL) {
        guard let link = AppLink(url, ownScheme: Self.ownScheme) else { return }
        open(link)
    }

    public func open(_ link: AppLink) {
        // Behind Settings › Privacy's lock, a link waits for the unlock: on the Mac a sheet it
        // opens, such as Waiting on you, would show above the window's cover. What you shared
        // still sends.
        if lock.isLocked, link != .share {
            lock.afterUnlock { [weak self] in self?.open(link) }
            return
        }
        switch link {
        case .share:
            lookForSharedItems()
        case .chat(let id, let text):
            let id = currentID(for: id)
            if let text {
                // Before the sign-in is read, `begin` would replace the box with the saved drafts.
                if isSignedIn { prefill(text, in: id) } else { pendingPrefills.append((id: id, text: text)) }
            }
            requestedContactID = id
        case .copied(let link):
            open(link)
        case .newMessage:
            requestedNewMessage = true
        case .setup(let address, let name):
            offerSetup(address: address, name: name)
        case .waiting:
            // Always: on a cold launch approvals aren't loaded yet (the offline cache has none), and
            // the list fills in as they come, or says nothing is waiting.
            requestedWaiting = true
        }
    }

    /// Puts `text` in a chat's message box, after anything already typed there, as sharing does.
    /// It never sends.
    func prefill(_ text: String, in id: Contact.ID) {
        let typed = drafts[id]
        guard !typed.contains(text) else { return }
        drafts[id] = typed.nonBlank == nil ? text : typed + "\n\n" + text
    }

    /// The link scheme only this build answers to: its bundle identifier.
    static var ownScheme: String? { Bundle.main.bundleIdentifier?.lowercased() }
}
