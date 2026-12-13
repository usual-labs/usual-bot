import Foundation

/// How much of the model's context a chat fills, and the tokens it has used, as the gateway
/// reports them (`session.usage`, and with every reply). Hermes keeps no cost for a chat.
public struct ChatUsage: Equatable, Sendable, Codable {
    public struct Context: Equatable, Sendable, Codable {
        public let used: Int
        public let max: Int
        public let percent: Int
        /// Counted by Hermes rather than reported by the provider.
        public let estimated: Bool
    }

    /// `nil` before the first reply tells the gateway how full the context is.
    public let context: Context?
    public let input: Int
    public let output: Int
    public let calls: Int
    public let compressions: Int

    init?(_ json: JSONValue?) {
        guard let json, case .object = json else { return nil }
        func int(_ key: String) -> Int { json[key]?.intValue ?? 0 }
        let max = int("context_max")
        context =
            max > 0
            ? Context(
                used: int("context_used"), max: max, percent: int("context_percent"),
                estimated: json["context_estimated"]?.boolValue ?? false)
            : nil
        input = int("input")
        output = int("output")
        calls = int("calls")
        compressions = int("compressions")
    }

    init(context: Context?, input: Int = 0, output: Int = 0, calls: Int = 0, compressions: Int = 0) {
        self.context = context
        self.input = input
        self.output = output
        self.calls = calls
        self.compressions = compressions
    }
}

/// Whether the provider still has this chat's prompt cached, so the next message reads it cheaply,
/// and until when (Hermes 0.23.6 and later, `prompt_cache_warm_until`). Hermes keeps it warm with
/// keep-alives where the provider allows and says when it goes cold.
public struct PromptCache: Equatable, Sendable {
    /// In the past once it's cold. Hermes says `0` when a model switch or a compaction emptied it.
    public let warmUntil: Date

    public func isWarm(at now: Date = .now) -> Bool { warmUntil > now }

    /// Hermes's epoch seconds. Leaving the field out means it doesn't know, which isn't "cold".
    init?(_ value: JSONValue?) {
        guard case .number(let seconds) = value, seconds >= 0 else { return nil }
        warmUntil = Date(timeIntervalSince1970: seconds)
    }

    /// The cache's time left wherever Hermes put it in `payload`: a live agent's usage says
    /// `cache_warm_until`, while a chat with no agent since a restart answers from the store, and
    /// the keep-alive frames say, `prompt_cache_warm_until`. Hermes reads both names itself.
    static func reported(in payload: JSONValue?) -> PromptCache? {
        for container in [payload?["usage"], payload] {
            for key in ["cache_warm_until", "prompt_cache_warm_until"] {
                if let cache = PromptCache(container?[key]) { return cache }
            }
        }
        return nil
    }
}

extension ChatThread {
    /// Asks the gateway how full this chat's context is. Keeps what's known if it can't answer:
    /// Hermes knows the context only once it has built the chat's agent again, after a restart or
    /// a while away, which waits for the next message.
    public func loadUsage() async {
        guard let sessionID, let channel = channel(),
            let result = try? await channel.call("session.usage", params: ["session_id": .string(sessionID)]),
            let usage = ChatUsage(result)
        else { return }
        if usage.context != nil || self.usage?.context == nil { self.usage = usage }
        notePromptCache(in: ["usage": result])
    }

    /// A report that leaves the field out keeps what's known.
    func notePromptCache(in payload: JSONValue?) {
        if let cache = PromptCache.reported(in: payload) { promptCache = cache }
    }

    /// Compression works between replies, one at a time.
    public var canCompress: Bool { canSend && !state.isRunning && !isCompressing }

    /// Summarises the older part of the conversation so the agent has room again. The transcript
    /// here stays as it is; a notice says what changed.
    public func compress() async {
        guard canCompress, let sessionID, let channel = channel() else { return }
        isCompressing = true
        defer { isCompressing = false }
        do {
            let result = try await channel.call(
                "session.compress", params: ["session_id": .string(sessionID)], timeout: .seconds(300))
            if let usage = ChatUsage(result["usage"]) { self.usage = usage }
            if let summary = result["summary"] {
                // The canonical protocol's receipt: a summary in words rather than token counts.
                if summary["noop"]?.boolValue == true {
                    state.addNotice(String(localized: "There was nothing to compress yet."))
                } else if summary["aborted"]?.boolValue == true {
                    state.addNotice(
                        String(localized: "Couldn't compress: no summary could be written, so nothing changed."))
                } else {
                    state.addNotice(
                        summary["headline"]?.stringValue?.nonBlank ?? String(localized: "Compressed the conversation."))
                }
                await loadUsage()
                return
            }
            guard result["status"]?.stringValue == "compressed", (result["removed"]?.intValue ?? 0) > 0 else {
                state.addNotice(String(localized: "There was nothing to compress yet."))
                return
            }
            let before = result["before_tokens"]?.intValue ?? 0
            let after = result["after_tokens"]?.intValue ?? 0
            state.addNotice(
                String(
                    localized:
                        "Compressed the conversation from about \(Self.tokens(before)) to \(Self.tokens(after)) tokens."
                ))
        } catch {
            state.addNotice(String(localized: "Couldn't compress: \(AppModel.describe(error))"))
        }
    }

    /// `12.3k`, `1.2M`: token counts for people.
    public nonisolated static func tokens(_ count: Int) -> String {
        switch count {
        case ..<1_000: "\(count)"
        case ..<1_000_000: (Double(count) / 1_000).formatted(.number.precision(.fractionLength(0...1))) + "k"
        default: (Double(count) / 1_000_000).formatted(.number.precision(.fractionLength(0...1))) + "M"
        }
    }
}
