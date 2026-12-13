import Foundation
import ImageIO
import Synchronization
import UniformTypeIdentifiers

/// Sends from the iPhone's share sheet, with the app's sign-in, so what you shared goes without
/// opening the app. When it can't, or can't be sure, it says why and the share sheet hands the
/// item to the app instead (`SharedItem.Target`). `docs/agents/decisions.md` › Sharing from other
/// apps says why each case goes to the app. The Mac's extension never sends: see `canSend`.
public struct ShareSender: Sendable {
    public enum Outcome: Equatable, Sendable {
        /// It's in the chat. The reply comes like any other.
        case sent
        /// The app sends it, for this reason.
        case handOff(String)
        /// It may be in the chat already, so the app mustn't send it again.
        case unconfirmed
    }

    /// Files up to this size in all go from here. An extension gets about 120 MB on iPhone, and a
    /// file goes as base64 inside a JSON frame, so it's in memory three or four times over; a photo
    /// converted to JPEG is decoded whole first.
    public static let fileLimit = 10 * 1024 * 1024
    /// A sign-in expiring within this is left to the app to renew, with room for a slow upload.
    static let renewalMargin: TimeInterval = 5 * 60
    /// Connecting and opening the chat; past this it's left for the app.
    static let openTimeout: Duration = .seconds(15)

    let store: any TokenStore
    let http: any HTTPTransport
    let makeSocket: GatewayConnector.SocketFactory
    let openTimeout: Duration

    init(
        store: any TokenStore, http: any HTTPTransport, makeSocket: @escaping GatewayConnector.SocketFactory,
        openTimeout: Duration = Self.openTimeout
    ) {
        self.store = store
        self.http = http
        self.makeSocket = makeSocket
        self.openTimeout = openTimeout
    }

    /// The share extension's: the app's sign-in, over the system's network.
    public static func live() -> ShareSender {
        ShareSender(
            store: KeychainTokenStore.forApp(), http: URLSession.shared, makeSocket: { URLSessionWebSocket(url: $0) })
    }

    /// Whether this extension can send at all. On the Mac the sign-in is in the login keychain,
    /// whose item trusts only the app, so reading it here would ask for the Mac's password.
    public static var canSend: Bool {
        #if os(iOS)
            true
        #else
            false
        #endif
    }

    /// Why the app has to send this, before trying: `nil` when the extension can try, and empty
    /// when there's nothing to tell you (the Mac, the demo).
    public static func handOffReason(to contact: Contact, files: [URL], targets: ShareTargets) -> String? {
        if targets.onlyTheAppReaches {
            return String(
                localized:
                    "Usual Bot reaches your gateway through its built-in Tailscale, which runs only inside the app.")
        }
        let size = files.reduce(0) { total, url in
            total + ((try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? fileLimit + 1)
        }
        if size > fileLimit || files.contains(where: decodesTooLarge) {
            return String(localized: "It's too large to send from the share sheet.")
        }
        if !canSend || targets.isDemo || (contact.kind != .agent && !files.isEmpty) { return "" }
        return nil
    }

    /// A photo converted to JPEG before it's sent (HEIC, HEIF, TIFF) is decoded whole, at 4 bytes a
    /// pixel, whatever its file size: a 3 MB, 24 MP HEIC takes about 98 MB. Past 12 MP (about 48 MB)
    /// the app sends it, where memory isn't the extension's.
    static let convertedPixelLimit = 12_000_000

    /// Whether converting the image at `url` could take more memory than the extension has. Read
    /// from its header, by its content rather than its name, as `Attachment.converting` may name it.
    static func decodesTooLarge(_ url: URL) -> Bool {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let identifier = CGImageSourceGetType(source) as String?, let type = UTType(identifier),
            type.conforms(to: .heic) || type.conforms(to: .heif) || type.conforms(to: .tiff)
        else { return false }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let width = properties?[kCGImagePropertyPixelWidth] as? Int ?? 0
        let height = properties?[kCGImagePropertyPixelHeight] as? Int ?? 0
        // Unreadable dimensions: don't guess.
        return width == 0 || height == 0 || width * height > convertedPixelLimit
    }

    /// Whether handing over for `reason` opens the app. The Mac's app sends in the background, and
    /// the demo's sends the next time it's open, unless something needs you to see it in the app.
    public static func opensApp(for reason: String, targets: ShareTargets) -> Bool {
        canSend && (!targets.isDemo || !reason.isEmpty)
    }

    /// Sends `text` and `files` to `contact` under `id`, which the gateway uses to tell a retry
    /// from a second message.
    public func send(
        _ text: String, files: [(name: String, url: URL)], to contact: Contact, on targets: ShareTargets, id: UUID
    ) async -> Outcome {
        let tokens: TokenSet
        do {
            guard let saved = try store.load(for: targets.gateway) else { return .handOff(Self.signIn) }
            tokens = saved
        } catch {
            return .handOff(Self.signIn)
        }
        // The extension never renews the sign-in (`AuthSession.renews`): one about to need it goes
        // to the app, which does.
        if tokens.expires(within: Self.renewalMargin, now: .now) { return .handOff("") }
        let auth = AuthSession(gateway: targets.gateway, tokens: tokens, store: store, http: http, renews: false)
        let connector = GatewayConnector(auth: auth, makeSocket: makeSocket)
        let connecting = Task { try await connector.connect() }
        guard let connected = await Self.result(of: connecting, within: openTimeout) else {
            connecting.cancel()
            Task { if let (channel, _) = try? await connecting.value { await channel.close() } }
            return .handOff(Self.unreachable)
        }
        let channel: JSONRPCChannel
        switch connected {
        case .success(let (opened, ready)):
            channel = opened
            // The dashboard's socket can't tell a retry from a second message, so the app sends there.
            guard ready.dialect == .canonical else {
                await channel.close()
                return .handOff("")
            }
        case .failure(GatewayError.signInRequired):
            return .handOff(Self.signIn)
        case .failure(let error) where error is AuthSession.RenewalLeftToApp:
            return .handOff("")
        case .failure:
            return .handOff(Self.unreachable)
        }
        defer { Task { await channel.close() } }
        if contact.kind == .agent {
            return await sendToBot(text, files: files, contact: contact, channel: channel, id: id)
        }
        return await sendToRoom(text, contact: contact, channel: channel, id: id)
    }

    private func sendToBot(
        _ text: String, files: [(name: String, url: URL)], contact: Contact, channel: JSONRPCChannel, id: UUID
    ) async -> Outcome {
        let profile = contact.details?.profile ?? contact.id
        let opening = Task {
            // By title, not the ID the app last saw: the chat may have started over since, and that
            // ID would resume the archived one.
            try await BotChat.open(profile: profile, knownID: nil, dialect: .canonical, on: channel)
        }
        guard case .success(let chat)? = await Self.result(of: opening, within: openTimeout) else {
            opening.cancel()
            return .handOff(Self.unreachable)
        }
        // A question the agent is waiting on would take the message as its answer.
        if !chat.openRequests.isEmpty {
            return .handOff(String(localized: "\(contact.name) is waiting for an answer from you."))
        }
        var sent: [AttachmentRef] = []
        for file in files {
            do {
                // One file in memory at a time: it's gone before the next is read.
                let attachment = try Self.attachment(file.name, at: file.url)
                sent.append(try await ChatThread.upload(attachment, sessionID: chat.sessionID, channel: channel))
            } catch {
                // Images staged so far stay on this socket, which closes; nothing reached the chat.
                return .handOff(Self.reason(error))
            }
        }
        do {
            // While a reply runs the gateway queues it behind the reply, as the app's queue does.
            _ = try await channel.call(
                "prompt.submit",
                params: [
                    "session_id": .string(chat.sessionID), "text": .string(ChatThread.message(text, with: sent)),
                    "submission_id": .string(id.uuidString),
                ])
            return .sent
        } catch GatewayError.rpc(let code, let message) {
            // Refused: it isn't in the chat.
            return .handOff(String(localized: "Hermes didn't take it (\(code)): \(message)"))
        } catch {
            return .unconfirmed
        }
    }

    /// Rooms take text only (`SharedItem.problem(sendingTo:)`), and only while the gateway's room
    /// service runs: otherwise the app shows why.
    private func sendToRoom(_ text: String, contact: Contact, channel: JSONRPCChannel, id: UUID) async -> Outcome {
        guard contact.id.hasPrefix("room:") else { return .handOff("") }
        let roomID = String(contact.id.dropFirst("room:".count))
        do {
            let state = try await channel.call("groups.state", params: ["room_id": .string(roomID)])
            guard let status = state["driver_status"], status["running"]?.boolValue != false else {
                return .handOff("")
            }
        } catch {
            return .handOff(Self.unreachable)
        }
        let clientID = id.uuidString.lowercased()
        do {
            _ = try await channel.call(
                "groups.send",
                params: [
                    "room_id": .string(roomID), "event_id": .string(clientID),
                    "payload": ["text": .string(text), "thread_id": .string(clientID)],
                ])
            return .sent
        } catch GatewayError.rpc(let code, let message) {
            return .handOff(String(localized: "Hermes didn't take it (\(code)): \(message)"))
        } catch {
            return .unconfirmed
        }
    }

    private static func attachment(_ name: String, at url: URL) throws -> Attachment {
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        return .converting(name: name, data: data)
    }

    private static func reason(_ error: any Error) -> String {
        if let tooLarge = error as? Attachment.TooLarge {
            return String(localized: "It's larger than Hermes takes (\(tooLarge.limit / 1024 / 1024) MB).")
        }
        return unreachable
    }

    private static let unreachable = String(localized: "Couldn't reach your gateway from the share sheet.")
    private static let signIn = String(localized: "Your gateway wants you to sign in again.")

    /// `task`'s result, or `nil` when it takes longer than `timeout`. Waiting on a task's value
    /// can't be cancelled, so this races the two instead.
    static func result<T: Sendable>(of task: Task<T, any Error>, within timeout: Duration) async
        -> Result<T, any Error>?
    {
        let once = Once()
        return await withCheckedContinuation { continuation in
            let finish: @Sendable (Result<T, any Error>?) -> Void = { result in
                let first = once.done.withLock { done in
                    defer { done = true }
                    return !done
                }
                if first { continuation.resume(returning: result) }
            }
            Task {
                let result = await task.result
                finish(result)
            }
            Task {
                try? await Task.sleep(for: timeout)
                finish(nil)
            }
        }
    }
}

/// Lets only the first of two racing tasks finish.
private final class Once: Sendable {
    let done = Mutex(false)
}
