import Foundation

/// What a helper printed lately (`subagent.tail`).
public struct HelperOutput: Equatable, Sendable {
    public let text: String
    /// Hermes keeps a helper's last 16 KB, and the app the end of that.
    public let isCut: Bool

    /// Enough to read how it's going; a peek shows the first lines and opens onto the rest.
    static let kept = 4000

    public init(text: String, isCut: Bool = false) {
        self.text = text
        self.isCut = isCut
    }
}

/// Helpers (Hermes's subagents) report through `subagent.*` events, which `LiveActivity` follows.
/// These are the calls about them, all addressed to this chat's live session: which run now, for a
/// chat that attaches while they do; Stop and Steer one; and what it printed lately. A gateway
/// that doesn't answer `subagent.list` gets none of them.
extension ChatThread {
    /// Stop, Steer and a helper's output are offered.
    public var controlsHelpers: Bool { helperControls || isDemo }

    /// Whether this helper can be stopped or told something from here.
    public func canControl(_ helper: LiveActivity.Helper) -> Bool {
        controlsHelpers && helper.isRunning && helper.subagentID != nil && (isAttached || isDemo)
    }

    /// Reads which helpers run in this chat. Their events only tell of what happens after the
    /// attach, so helpers already running would show only once they next did something.
    func checkHelpers() {
        guard let sessionID, let channel = channel() else { return }
        let asked = Date.now
        Task { [weak self] in
            do {
                let result = try await channel.call("subagent.list", params: ["session_id": .string(sessionID)])
                guard let self, self.sessionID == sessionID else { return }
                self.helperControls = true
                self.state.live.adoptHelpers(result["subagents"], asked: asked)
            } catch GatewayError.rpc(let code, _) where code == -32601 {
                self?.helperControls = false
            } catch {
                // Anything else leaves what this chat knew: the next attach asks again.
            }
        }
    }

    /// After Stop: helpers in the background run on, and the reply's own were stopped with it.
    /// The list says which still run. A gateway without one: all are taken as stopped.
    func helpersAfterStop() {
        guard !isDemo else { return }
        guard helperControls else {
            state.live.stopRunningHelpers(at: .now)
            state.live.dropFinishedHelpers()
            return
        }
        checkHelpers()
    }

    /// Stops one helper. The others and the reply go on; Hermes tells the Bot it was stopped.
    public func stopHelper(_ id: String) {
        guard !busyHelpers.contains(id), let helper = state.live.helpers.first(where: { $0.id == id }),
            canControl(helper), let subagentID = helper.subagentID
        else { return }
        if isDemo {
            state.live.changeHelper(id) { $0.end(.stopped, at: .now) }
            return
        }
        guard let sessionID, let channel = channel() else { return }
        busyHelpers.insert(id)
        Task {
            defer { busyHelpers.remove(id) }
            do {
                let result = try await channel.call(
                    "subagent.interrupt",
                    params: ["session_id": .string(sessionID), "subagent_id": .string(subagentID)])
                if result["found"]?.boolValue == false {
                    // Either it ended and its end didn't reach this app, or Hermes lists it but
                    // can't reach it from this session: the list follows a chat's lineage, Stop
                    // needs the exact live session (a reattach, a compressed chat).
                    let asked = Date.now
                    let list = try await channel.call("subagent.list", params: ["session_id": .string(sessionID)])
                    state.live.adoptHelpers(list["subagents"], asked: asked)
                    if state.live.helpers.contains(where: { $0.id == id && $0.isRunning }) {
                        state.addNotice(
                            simple: String(localized: "A helper is still working, and this chat can't stop it."),
                            advanced: String(
                                localized:
                                    "“\(helper.goal)” is still working, but Hermes can't stop it from this chat."
                            ))
                    }
                } else {
                    // Hermes's own end for it, which follows, says how it ended.
                    state.live.changeHelper(id) { $0.end(.stopped, at: .now) }
                }
            } catch {
                let reason = AppModel.describe(error)
                state.addNotice(
                    simple: String(localized: "Couldn't stop a helper: \(reason)"),
                    advanced: String(localized: "Couldn't stop “\(helper.goal)”: \(reason)"))
            }
        }
    }

    /// Tells a running helper something, as Steer tells the Bot. It reads it once its current
    /// step is done.
    public func steerHelper(_ id: String, with text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !busyHelpers.contains(id), let helper = state.live.helpers.first(where: { $0.id == id }),
            canControl(helper), let subagentID = helper.subagentID
        else { return }
        if isDemo {
            state.live.changeHelper(id) { $0.steer = text }
            return
        }
        guard let sessionID, let channel = channel() else { return }
        busyHelpers.insert(id)
        Task {
            defer { busyHelpers.remove(id) }
            do {
                let result = try await channel.call(
                    "subagent.steer",
                    params: [
                        "session_id": .string(sessionID), "subagent_id": .string(subagentID), "text": .string(text),
                    ])
                if result["status"]?.stringValue == "rejected" {
                    state.addNotice(
                        String(localized: "“\(helper.goal)” couldn't take your message. It may be finishing."))
                } else {
                    state.live.changeHelper(id) { $0.steer = text }
                }
            } catch {
                state.addNotice(
                    String(localized: "Couldn't send that to “\(helper.goal)”: \(AppModel.describe(error))"))
            }
        }
    }

    /// The end of what a running helper has written so far; `nil` when there's nothing yet or the
    /// gateway can't say.
    public func helperOutput(_ id: String) async -> HelperOutput? {
        guard controlsHelpers, let helper = state.live.helpers.first(where: { $0.id == id }),
            let subagentID = helper.subagentID
        else { return nil }
        #if DEBUG
            if isDemo { return DemoHelpers.output[subagentID].map { HelperOutput(text: $0) } }
        #endif
        guard let sessionID, let channel = channel(),
            let result = try? await channel.call(
                "subagent.tail", params: ["session_id": .string(sessionID), "subagent_id": .string(subagentID)]),
            result["available"]?.boolValue == true,
            let text = result["text"]?.stringValue?.nonBlank
        else { return nil }
        let isCut = result["truncated"]?.boolValue == true || text.count > HelperOutput.kept
        return HelperOutput(text: String(text.suffix(HelperOutput.kept)), isCut: isCut)
    }
}
