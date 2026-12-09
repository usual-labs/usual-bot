import Foundation

/// Where an open chat left off on the last link, as `client.hello` asks for it.
struct ReplayCursor: Sendable, Equatable {
    /// The Bot whose session it is: the gateway routes a session by its profile.
    let profile: String
    let point: BotChat.RejoinPoint
}

/// One chat's part of a `client.hello` answer, asked from `point`.
struct HelloWindow: Sendable, Equatable {
    enum Replay: Sendable, Equatable {
        /// The `session.events.since` answer, as that call gives it.
        case events(JSONValue)
        /// `not_found`: Hermes no longer has the session.
        case gone
    }

    let point: BotChat.RejoinPoint
    let replay: Replay
}

/// Hermes 1.0 folds a reconnect's first calls into one (`client.hello`, read from the 1.0 source):
/// the capabilities, and each open chat's `session.events.since`, in one round trip. The gateway
/// reads each window through the same handler as the call it replaces, so it also sets the
/// socket's replay cursor that the chat's `session.resume` writes from (`BotChat.catchUp`).
extension JSONRPCChannel {
    /// Hermes takes at most this many sessions in one hello (`MAX_HELLO_SESSIONS`).
    static let helloLimit = 256

    /// The connection's first call, and its capabilities answer: `client.hello` when the gateway
    /// offers it, carrying `cursors`; otherwise, or when it's refused, `client.capabilities` as
    /// before, on the same socket.
    func handshake(_ ready: GatewayReady, cursors: [ReplayCursor]) async throws -> JSONValue {
        if ready.resumedHandshake, let capabilities = try await hello(cursors) { return capabilities }
        // Without this the gateway fails approval requests at once instead of asking the app.
        return try await call("client.capabilities", params: ["server_requests": true])
    }

    /// Sends `client.hello` and keeps each chat's window for its catch-up. `nil` when the gateway
    /// refuses it (`-32601` from one without it): the old sequence follows on this socket.
    func hello(_ cursors: [ReplayCursor]) async throws -> JSONValue? {
        var asked: [String: ReplayCursor] = [:]
        var watermarks: [String: JSONValue] = [:]
        var epochs: [String: JSONValue] = [:]
        var profiles: [String: JSONValue] = [:]
        for cursor in cursors where asked[cursor.point.sessionID] == nil && asked.count < Self.helloLimit {
            let session = cursor.point.sessionID
            asked[session] = cursor
            watermarks[session] = .number(Double(cursor.point.sequence))
            epochs[session] = .string(cursor.point.epoch)
            profiles[session] = .string(cursor.profile)
        }
        let result: JSONValue
        do {
            result = try await send(
                "client.hello",
                params: [
                    "capabilities": ["server_requests": true], "watermarks": .object(watermarks),
                    "session_epochs": .object(epochs), "session_profiles": .object(profiles),
                ])
        } catch {
            guard isOpen else { throw error }
            Trace.event("hello.refused", "reason=\(Trace.reason(error))")
            return nil
        }
        var kept = 0
        for entry in CanonicalProtocol.rows(result["per_session_replay"]) {
            guard let session = entry["session_id"]?.stringValue, let cursor = asked[session] else { continue }
            switch entry["error"]?.stringValue {
            case nil: helloWindows[session] = HelloWindow(point: cursor.point, replay: .events(entry))
            case "not_found"?: helloWindows[session] = HelloWindow(point: cursor.point, replay: .gone)
            // Refused for now, not gone: the chat asks on its own, as without the hello.
            default: continue
            }
            kept += 1
        }
        // `open_requests` isn't handed on: each chat's `session.resume` that follows lists the same
        // requests, and that's how they reach the chat, once.
        Trace.event("hello.ok", "asked=\(asked.count) windows=\(kept)")
        return result["capabilities_result"] ?? [:]
    }

    /// The hello's window for the chat catching up from `point`, once. `nil` when there's none, or
    /// it was asked from elsewhere, as when the chat took in events after the hello went.
    func takeHelloWindow(_ point: BotChat.RejoinPoint) -> HelloWindow.Replay? {
        guard let window = helloWindows.removeValue(forKey: point.sessionID), window.point == point else {
            return nil
        }
        // As a `session.events.since` answer's fences are (`absorb`).
        if case .events(let replay) = window.replay { canonical.absorbFences(replay, session: point.sessionID) }
        return window.replay
    }
}
