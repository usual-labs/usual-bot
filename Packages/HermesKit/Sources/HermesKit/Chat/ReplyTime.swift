import Foundation

/// How long a finished reply took and the steps it went through, as this device watched it run.
///
/// Only a turn this device saw from `message.start` to `message.complete` without missing an
/// event gets one: a reply joined halfway, or across a drop, would count only part of its steps.
/// The gateway's `session.info` says when a running turn began (`turn_started_at`), which the
/// working line uses, but no event or history row says how long a finished one or its steps took.
/// A reloaded chat keeps the times it had (`keepLiveDetails(from:)`), and the offline cache keeps
/// them across a relaunch.
public struct ReplyTime: Equatable, Sendable, Codable {
    public struct Step: Identifiable, Equatable, Sendable, Codable {
        public enum Kind: Equatable, Sendable, Codable {
            /// A tool call: the tool's name and what it worked on.
            case tool(name: String, context: String)
            /// The model working out what to do next: before a call, or before the reply's words.
            case thinking
        }

        public let id: String
        public let kind: Kind
        /// A call's time is the gateway's own (`duration_s`); thinking runs from its first event to
        /// whatever followed. `nil` when the gateway didn't say.
        public var seconds: TimeInterval?
        public var failed = false

        public init(id: String, kind: Kind, seconds: TimeInterval? = nil, failed: Bool = false) {
            self.id = id
            self.kind = kind
            self.seconds = seconds
            self.failed = failed
        }
    }

    public var steps: [Step]
    /// From the turn starting to it ending.
    public var seconds: TimeInterval

    public init(steps: [Step], seconds: TimeInterval) {
        self.steps = steps
        self.seconds = seconds
    }

    /// A reply quicker than this gets no line: it would sit under nearly every short answer.
    public static let shortestReply: TimeInterval = 5
    /// Thinking shorter than this isn't a step of its own, and a step this quick shows no time.
    public static let shortestStep: TimeInterval = 1
}

/// The running turn's time so far, which becomes its reply's `ReplyTime` when it ends.
struct ReplyClock: Equatable, Sendable {
    let began: Date
    private(set) var steps: [ReplyTime.Step] = []
    private var thinkingSince: Date?
    /// Events went by unseen (a drop the chat caught up on), so the steps are incomplete and the
    /// times of those replayed all at once are wrong. The working line still counts from `began`.
    var missedEvents = false

    init(began: Date, missedEvents: Bool = false) {
        self.began = began
        self.missedEvents = missedEvents
    }

    /// A start time the gateway sent as Unix seconds, when it's one this could be: a day back at
    /// most, and not ahead of this device by more than a clock's drift.
    static func gatewayDate(_ value: JSONValue?, now: Date) -> Date? {
        guard case .number(let seconds) = value else { return nil }
        let date = Date(timeIntervalSince1970: seconds)
        guard date <= now.addingTimeInterval(60), date > now.addingTimeInterval(-86_400) else { return nil }
        return date
    }

    mutating func think(at now: Date) {
        if thinkingSince == nil { thinkingSince = now }
    }

    mutating func stopThinking(at now: Date) {
        guard let since = thinkingSince else { return }
        thinkingSince = nil
        let seconds = now.timeIntervalSince(since)
        guard seconds >= ReplyTime.shortestStep else { return }
        steps.append(ReplyTime.Step(id: "thinking-\(steps.count)", kind: .thinking, seconds: seconds))
    }

    mutating func startTool(id: String, name: String, context: String, at now: Date) {
        stopThinking(at: now)
        guard !steps.contains(where: { $0.id == id }) else { return }
        steps.append(ReplyTime.Step(id: id, kind: .tool(name: name, context: context)))
    }

    mutating func finishTool(id: String, seconds: TimeInterval?, failed: Bool) {
        guard let index = steps.lastIndex(where: { $0.id == id }) else { return }
        steps[index].seconds = seconds
        steps[index].failed = failed
    }

    /// The reply's time, when it's whole and long enough to mention.
    func finished(at now: Date) -> ReplyTime? {
        guard !missedEvents else { return nil }
        var clock = self
        clock.stopThinking(at: now)
        let seconds = now.timeIntervalSince(began)
        guard seconds >= ReplyTime.shortestReply else { return nil }
        return ReplyTime(steps: clock.steps, seconds: seconds)
    }
}

extension ThreadState {
    /// Finished replies' times, by the reply's item ID.
    public var replyTimes: [Int: ReplyTime] { storedReplyTimes ?? [:] }

    /// When the running turn began: on this device's clock when it saw the start, otherwise the
    /// gateway's `turn_started_at` (`adoptTurnStart`). `nil` when neither is known.
    public var replyBegan: Date? { replyClock?.began }

    /// Follows the running turn's steps, before the event is applied. A turn ending is
    /// `finishReplyTime(since:at:)`'s.
    mutating func time(_ event: GatewayEvent, at now: Date) {
        let payload = event.payload
        switch event.type {
        case "message.start":
            // A turn sent from here is running already; one started elsewhere starts afresh. Seen
            // in a catch-up, the start arrived late and the steps came all at once.
            if replyClock == nil || !isRunning {
                replyClock = ReplyClock(began: now, missedEvents: replayingEvents)
            }
        case "thinking.delta" where payload["text"]?.stringValue?.isEmpty != false:
            // Hermes clears its spinner with an empty one when the model call returns.
            replyClock?.stopThinking(at: now)
        case "thinking.delta", "reasoning.delta":
            replyClock?.think(at: now)
        case "message.delta" where payload["text"]?.stringValue?.isEmpty == false:
            replyClock?.stopThinking(at: now)
        case "message.interim":
            replyClock?.stopThinking(at: now)
        case "tool.start":
            guard let id = payload["tool_id"]?.stringValue else { return }
            replyClock?.startTool(
                id: id, name: payload["name"]?.stringValue ?? "tool", context: payload["context"]?.stringValue ?? "",
                at: now)
        case "tool.complete":
            guard let id = payload["tool_id"]?.stringValue else { return }
            var seconds: TimeInterval?
            if case .number(let value) = payload["duration_s"] { seconds = value }
            replyClock?.finishTool(
                id: id, seconds: seconds, failed: Self.failed(payload["result"]?.unwrappingObjectString))
        default:
            break
        }
    }

    /// The turn that began at item `start` ended: its newest reply takes the turn's time. A turn
    /// that ended without a reply has nothing to put it under.
    mutating func finishReplyTime(since start: Int, at now: Date) {
        defer { replyClock = nil }
        guard let time = replyClock?.finished(at: now),
            let reply = items[min(start, items.count)...].last(where: \.isReply)
        else { return }
        var times = replyTimes
        times[reply.id] = time
        storedReplyTimes = times
    }

    /// The chat is catching up on events it missed: the running turn's steps can't be trusted.
    public mutating func missedReplyEvents() {
        replyClock?.missedEvents = true
    }

    /// Events from now until `endReplay()` arrive late, in a batch: a turn they start gets no line.
    /// `missed`: some went by unseen, so a turn already being timed gets none either.
    mutating func beginReplay(missed: Bool) {
        replayingEvents = true
        if missed { missedReplyEvents() }
    }

    mutating func endReplay() {
        replayingEvents = false
    }

    /// The gateway's `session.info`: a running turn whose start this device didn't see counts from
    /// `turn_started_at` on the working line. Its steps weren't seen, so it gets no finished line.
    mutating func adoptTurnStart(_ info: JSONValue, now: Date = .now) {
        guard isRunning, replyClock?.missedEvents != false,
            let began = ReplyClock.gatewayDate(info["turn_started_at"], now: now), began != replyClock?.began
        else { return }
        replyClock = ReplyClock(began: began, missedEvents: true)
    }

    /// Keeps only the times of replies still in `items`.
    mutating func dropStaleReplyTimes() {
        guard let stored = storedReplyTimes, !stored.isEmpty else { return }
        let ids = Set(items.map(\.id))
        let kept = stored.filter { ids.contains($0.key) }
        storedReplyTimes = kept.isEmpty ? nil : kept
    }

    /// Carries finished replies' times over from the transcript this one replaces, by finding
    /// each reply again by its words and time.
    mutating func keepReplyTimes(from earlier: ThreadState) {
        guard !earlier.replyTimes.isEmpty else { return }
        var times = replyTimes
        for (itemID, time) in earlier.replyTimes {
            guard let item = earlier.items.first(where: { $0.id == itemID }), let point = ReturnPoint(item),
                let found = point.find(in: items), times[found] == nil
            else { continue }
            times[found] = time
        }
        storedReplyTimes = times.isEmpty ? nil : times
    }

    /// Sets a reply's time, for the demo.
    mutating func setReplyTime(_ time: ReplyTime, for itemID: Int) {
        var times = replyTimes
        times[itemID] = time
        storedReplyTimes = times
    }

    /// Shows the running turn as begun at `date`, for the demo.
    mutating func showReplyBegan(_ date: Date) {
        replyClock = ReplyClock(began: date)
    }
}
