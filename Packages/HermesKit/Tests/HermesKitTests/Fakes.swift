import Foundation
import Synchronization

@testable import HermesKit

/// An HTTP transport that answers from a closure and records every request.
final class ScriptedHTTP: HTTPTransport {
    typealias Handler = @Sendable (URLRequest) async throws -> (Int, String)

    private let handler: Handler
    private let log = Mutex<[URLRequest]>([])

    init(_ handler: @escaping Handler) {
        self.handler = handler
    }

    var requests: [URLRequest] { log.withLock { $0 } }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        log.withLock { $0.append(request) }
        let (status, body) = try await handler(request)
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        return (Data(body.utf8), response)
    }
}

final class MemoryTokenStore: TokenStore {
    private let items = Mutex<[URL: TokenSet]>([:])
    let refreshLock: RefreshLock?

    init(refreshLock: RefreshLock? = nil) {
        self.refreshLock = refreshLock
    }

    func load(for gateway: GatewayAddress) throws -> TokenSet? { items.withLock { $0[gateway.baseURL] } }
    func save(_ tokens: TokenSet, for gateway: GatewayAddress) throws {
        items.withLock { $0[gateway.baseURL] = tokens }
    }
    func delete(for gateway: GatewayAddress) throws { _ = items.withLock { $0.removeValue(forKey: gateway.baseURL) } }
}

/// One end of a WebSocket that a test drives: `deliver` pushes frames to the client,
/// `sent` shows what the client wrote.
final class FakeSocket: WebSocketConnection {
    private struct Inbox {
        var queue: [String] = []
        var waiter: CheckedContinuation<String?, Never>?
        var closed = false
    }

    private let inbox = Mutex(Inbox())
    private let outbound = Mutex<[String]>([])

    var isClosed: Bool { inbox.withLock { $0.closed } }

    var sent: [JSONValue] {
        outbound.withLock { $0 }.compactMap { try? JSONDecoder().decode(JSONValue.self, from: Data($0.utf8)) }
    }

    /// What `sent` asked for, in order, for a wait that gave up to say.
    var sentMethods: [String] { sent.map { $0["method"]?.stringValue ?? "reply" } }

    func deliver(_ text: String) {
        let waiter = inbox.withLock { inbox -> CheckedContinuation<String?, Never>? in
            if let waiter = inbox.waiter.take() { return waiter }
            inbox.queue.append(text)
            return nil
        }
        waiter?.resume(returning: text)
    }

    /// The goal a chat reads when it attaches (`session.control.read`), answered here so tests
    /// about anything else don't have to: `nil` is a gateway without goals, which refuses the
    /// call. The read stays out of `sent`.
    let goalControl = Mutex<JSONValue?>(nil)
    /// The background processes a chat reads when it attaches and after each reply
    /// (`process.list`), answered the same way: `nil` refuses the call. `processReads` counts them.
    let processes = Mutex<JSONValue?>(nil)
    let processReads = Mutex(0)
    /// The helpers a chat reads when it attaches (`subagent.list`), answered the same way: `nil`
    /// refuses the call.
    let helpers = Mutex<JSONValue?>(nil)
    /// The checkouts a chat reads when it attaches and after each reply (`session.worktrees`),
    /// answered the same way: `nil` refuses the call. `worktreeReads` counts them.
    let worktrees = Mutex<JSONValue?>(nil)
    let worktreeReads = Mutex(0)

    func send(_ text: String) async throws {
        if let frame = try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8)),
            let method = frame["method"]?.stringValue,
            ["session.control.read", "process.list", "subagent.list", "session.worktrees"].contains(method)
        {
            var reply: [String: JSONValue] = ["jsonrpc": "2.0", "id": frame["id"] ?? .null]
            let answer: JSONValue?
            if method == "process.list" {
                processReads.withLock { $0 += 1 }
                answer = processes.withLock { $0 }.map { ["processes": $0] }
            } else if method == "subagent.list" {
                answer = helpers.withLock { $0 }.map { ["subagents": $0] }
            } else if method == "session.worktrees" {
                worktreeReads.withLock { $0 += 1 }
                answer = worktrees.withLock { $0 }.map { ["worktrees": $0] }
            } else {
                answer = goalControl.withLock { $0 }.map { ["control": $0] }
            }
            if let answer {
                reply["result"] = answer
            } else {
                reply["error"] = ["code": -32601, "message": .string("unknown method: \(method)")]
            }
            deliver(String(decoding: try JSONEncoder().encode(JSONValue.object(reply)), as: UTF8.self))
            return
        }
        outbound.withLock { $0.append(text) }
    }

    func receive() async throws -> String {
        let text: String? = await withCheckedContinuation { continuation in
            let immediate = inbox.withLock { inbox -> String?? in
                if !inbox.queue.isEmpty { return .some(inbox.queue.removeFirst()) }
                if inbox.closed { return .some(nil) }
                inbox.waiter = continuation
                return nil
            }
            if let immediate { continuation.resume(returning: immediate) }
        }
        guard let text else { throw GatewayError.disconnected }
        return text
    }

    func close() {
        let waiter = inbox.withLock { inbox in
            inbox.closed = true
            return inbox.waiter.take()
        }
        waiter?.resume(returning: nil)
    }
}

extension Optional {
    fileprivate mutating func take() -> Wrapped? {
        defer { self = nil }
        return self
    }
}

extension URLRequest {
    var jsonBody: JSONValue? {
        httpBody.flatMap { try? JSONDecoder().decode(JSONValue.self, from: $0) }
    }
}

let testGateway = try! GatewayAddress(parsing: "http://100.101.102.103:9119")

func tokenJSON(access: String, refresh: String, expiresAt: Double) -> String {
    """
    {"access_token":"\(access)","refresh_token":"\(refresh)","token_type":"Bearer",\
    "expires_at":\(expiresAt),"provider":"nous","user_id":"u1"}
    """
}

extension Duration {
    /// For `JSONRPCChannel`'s `probeAfter` and `heartbeatInterval` in tests not about them: a test
    /// that runs past the real 4 s probe or 15 s heartbeat, on a busy or background-priority Mac,
    /// would otherwise get a `gateway.ping` where it expects its next request.
    static let noProbe = Duration.seconds(3600)
}

extension ChatThread {
    /// What a wait that gave up on this chat says it saw: enough to tell lost from late.
    var seenByWait: String {
        let queue = queue.map { "\($0.id) “\($0.text)” admission=\($0.admissionID ?? "none") held=\($0.isHeld)" }
        let last = state.items.suffix(3).map { "\($0.content)" }
        return "phase=\(phase) attached=\(isAttached) running=\(state.isRunning) uploading=\(isUploading) "
            + "queue=\(queue) last items=\(last)"
    }
}
