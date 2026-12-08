import Foundation
import Observation

/// One Inbox result, open to read and to reply to. Reading doesn't attach: the run's messages come
/// from its stored session. The first reply attaches to that session and carries the run on as a
/// chat, as Hermes's own apps do: Hermes turns a finished run into an ordinary chat on its first
/// message. The reply streams here; the Bot's own chat isn't touched.
@MainActor
@Observable
public final class InboxChat: Identifiable {
    public enum Phase: Equatable {
        case loading
        case ready
        case failed(String)
    }

    public let result: InboxResult
    nonisolated public var id: InboxResult.ID { result.id }
    public private(set) var state = ThreadState()
    public private(set) var phase: Phase = .loading
    /// Why the last reply didn't go, until the next one.
    public private(set) var problem: String?
    /// Attaching or sending a reply.
    public private(set) var isSending = false

    /// The live session once a reply attached to it.
    @ObservationIgnored private(set) var sessionID: String?
    @ObservationIgnored private let backend: any InboxBackend

    init(result: InboxResult, backend: any InboxBackend) {
        self.result = result
        self.backend = backend
    }

    /// Whether a reply can go: the run has ended, and nothing is running in it now.
    public var canReply: Bool { !result.running && phase == .ready && !state.isRunning && !isSending }

    /// Reads the run's messages. While a reply is attached, its live state wins.
    public func load() async {
        guard sessionID == nil else { return }
        do {
            let history = try await backend.messages(of: result)
            guard sessionID == nil else { return }
            state = ThreadState(history: history, running: result.running)
            phase = .ready
        } catch {
            if phase != .ready { phase = .failed(RoutineList.describe(error)) }
        }
    }

    /// Replies in the run's session, attaching to it first.
    public func reply(_ text: String) async {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard canReply, !text.isEmpty else { return }
        isSending = true
        problem = nil
        defer { isSending = false }
        do {
            if sessionID == nil {
                let opened = try await backend.attach(result)
                sessionID = opened.sessionID
                state = ThreadState(history: opened.history, running: opened.running, inflight: opened.inflight)
                guard !opened.running else {
                    problem = String(localized: "It's still running. Reply when it's done.")
                    return
                }
            }
            guard let sessionID else { return }
            state.sendLocally(text)
            if let answer = try await backend.submit(text, sessionID: sessionID) {
                // The demo's answer; a gateway's arrives as events.
                state.apply(
                    GatewayEvent(
                        type: "message.complete", sessionID: sessionID, seq: nil, payload: ["text": .string(answer)]))
            }
        } catch {
            state.endTurnLocally()
            problem = String(localized: "Couldn't send: \(AppModel.describe(error))")
        }
    }

    func apply(_ event: GatewayEvent) {
        state.apply(event)
    }

    /// The socket dropped. A reply under way is shown as stopped; the next reply attaches again.
    func detached() {
        guard sessionID != nil else { return }
        sessionID = nil
        if state.isRunning { state.endTurnLocally() }
    }

    func close() {
        guard let sessionID else { return }
        self.sessionID = nil
        let backend = backend
        Task { await backend.detach(sessionID: sessionID) }
    }
}
