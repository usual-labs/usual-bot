import Foundation

/// One thing shown in a chat, in order.
public struct TranscriptItem: Identifiable, Equatable, Sendable, Codable {
    public enum Content: Equatable, Sendable, Codable {
        case user(String)
        case assistant(String)
        /// A reply in a room from the member with this room member ID.
        case member(id: String, text: String)
        /// Consecutive tool calls, shown as one collapsible line.
        case activity([ToolStep])
        /// A centred system line, e.g. "Stopped" or an error.
        case notice(String)
        /// A notice that names a command or a helper's goal: the Simple view shows `simple`, which
        /// names neither, and the Advanced view `advanced`.
        case viewNotice(simple: String, advanced: String)
        /// What a background task (`/bg`) came back with: the task you gave and the agent's answer.
        case background(task: String, result: String)
        /// What a Hermes command printed, laid out for a terminal (tables, aligned columns).
        case output(String)
        /// Work Hermes finished on its own, such as a background process: a title, and what it
        /// reported for anyone who wants to look.
        case result(title: String, detail: String)
        /// A routine's output delivered into its Bot Chat (`GatewayTurn`), shown in full: it's often
        /// the main thing the Bot sends you, and folded away it went unread. `output` can be empty.
        case routine(name: String, output: String)
        /// Another Bot's message, which started a turn here (`GatewayTurn`). `from` is its name;
        /// a note wants no reply.
        case botMessage(from: String, text: String, isNote: Bool)
        /// A message this chat's Bot sent other Bots.
        case botAsk(BotAsk)
        /// What came back from them, which starts a turn here.
        case botAnswer([BotAnswer])
        /// A finished turn's to-do list and the helpers it used. They stay where they were shown
        /// while it ran, so the end of a turn doesn't pull the conversation down.
        case progress(todos: [LiveActivity.Todo], helpers: [LiveActivity.Helper])
        /// A card a plugin posted (`PluginCard`): nobody's message, and no turn of the Bot's.
        case pluginCard(PluginCard)
        /// Approvals you answered in a turn, folded into one line (`AnsweredApproval`).
        case approvals([AnsweredApproval])
        /// A voice call in this chat that came up, and how long it was: drawn by the app and kept
        /// only here and in the offline cache. The gateway never hears of it.
        case voiceCall(seconds: Int)
    }

    public let id: Int
    public var content: Content
    /// The message's row in the gateway's store, which reactions address. Messages that arrived
    /// live have none until the chat reloads.
    public var rowID: Int?
    /// Emoji reactions, one per author at most.
    public var reactions: [Reaction] = []
    /// When it was said: the gateway's time for history, the time it arrived for the rest. `nil`
    /// when the gateway didn't say, and in caches written before dates were kept.
    public var date: Date?

    init(id: Int, content: Content, rowID: Int? = nil, reactions: [Reaction] = [], date: Date? = nil) {
        self.id = id
        self.content = content
        self.rowID = rowID
        self.reactions = reactions
        self.date = date
    }

    public init(from decoder: any Decoder) throws {
        // Caches written before reactions existed have neither field.
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(Int.self, forKey: .id)
        content = try container.decode(Content.self, forKey: .content)
        // A row cached as your message may be one only its wording tells apart, read before this
        // app knew it: a message sent while the Bot worked, still wrapped for the model, or a
        // notice that lost its kind in a compaction (`GatewayTurn.content`).
        if case .user(let text) = content, let read = GatewayTurn.content(text: text, kind: nil, title: nil) {
            content = read
        }
        rowID = try container.decodeIfPresent(Int.self, forKey: .rowID)
        reactions = try container.decodeIfPresent([Reaction].self, forKey: .reactions) ?? []
        date = try container.decodeIfPresent(Date.self, forKey: .date)
    }

    private enum CodingKeys: String, CodingKey { case id, content, rowID, reactions, date }
}

extension TranscriptItem {
    /// The role of the store row a reaction on this item addresses; `nil` for what can't take one.
    var reactionRole: String? {
        switch content {
        case .user: "user"
        case .assistant: "assistant"
        default: nil
        }
    }

    /// Whether Hermes stores this as a `user` row: your message, and the turns and notes it writes
    /// itself (a routine's or process's result, another Bot's message, a goal's step, a card).
    /// "The newest user message" on the gateway means the newest of these.
    var isUserRow: Bool {
        switch content {
        case .user, .routine, .botMessage, .botAnswer, .result, .pluginCard: true
        case .notice(let text): text == GatewayTurn.goalStep || text == GatewayTurn.resumedNotice
        default: false
        }
    }
}

/// An emoji on a message. Hermes keeps one per author (you, or the agent) and shows them on every
/// app attached to the chat; the agent's model never sees yours.
public struct Reaction: Equatable, Sendable, Codable {
    public let emoji: String
    public let byAgent: Bool

    public init(emoji: String, byAgent: Bool) {
        self.emoji = emoji
        self.byAgent = byAgent
    }

    /// Reads the gateway's `{"emoji", "author"}` rows.
    static func list(_ value: JSONValue?) -> [Reaction] {
        guard case .array(let rows) = value else { return [] }
        return rows.compactMap { row in
            row["emoji"]?.stringValue.map { Reaction(emoji: $0, byAgent: row["author"]?.stringValue == "agent") }
        }
    }

    /// Your reactions after picking `emoji` (Tapback rules): the same one again removes it, a
    /// different one replaces it, `nil` clears it.
    static func toggling(_ emoji: String?, in reactions: [Reaction]) -> [Reaction] {
        let previous = reactions.first { !$0.byAgent }
        var next = reactions.filter(\.byAgent)
        if let emoji, previous?.emoji != emoji { next.append(Reaction(emoji: emoji, byAgent: false)) }
        return next
    }
}

/// One tool call the agent made.
public struct ToolStep: Identifiable, Equatable, Sendable, Codable {
    public enum State: Equatable, Sendable, Codable {
        case running, done, failed
    }

    public let id: String
    public var name: String
    /// A short argument preview from the gateway, e.g. a file path or command.
    public var context: String
    public var summary: String?
    public var duration: TimeInterval?
    public var state: State
    /// How far a long step has got, when the tool says.
    public var progress: String? = nil
    /// What a speech call (`SpokenAudio.toolNames`) was asked to say, which becomes its voice
    /// memo's transcript.
    public var spokenText: String? = nil
    /// The audio files that call made, when the gateway said (`result.file_paths` live, the
    /// requested `output_path` in history).
    public var audioFiles: [String]? = nil
    /// A `terminal` call's full command, and what it printed and exited with once it ends live
    /// (`BotCommand`). History keeps no result, so a reloaded chat has the command alone.
    public var command: String? = nil
    public var output: String? = nil
    public var exitCode: Int? = nil
}

/// A message from `session.resume`: the gateway's display projection of the stored history.
struct HistoryMessage: Decodable, Sendable, Equatable {
    let role: String
    let text: String?
    /// Tool rows only.
    let name: String?
    let context: String?
    let toolCallId: String?
    /// Unix seconds, when the gateway knows it.
    let timestamp: Double?
    var date: Date? { timestamp.map(Date.init(timeIntervalSince1970:)) }
    /// The message's row in the store; reactions address it.
    let rowId: Int?
    let reactions: [Reaction]
    /// What kind of row this is, when it isn't an ordinary message.
    let displayKind: String?
    /// The short title Hermes gave a row of that kind.
    let displayText: String?
    /// Tool rows: the call's arguments.
    let args: JSONValue?
    /// The words a stopped reply got to: Hermes marks the turn's closing row so.
    var interrupted = false

    init(
        role: String, text: String? = nil, name: String? = nil, context: String? = nil, toolCallId: String? = nil,
        timestamp: Double? = nil, rowId: Int? = nil, reactions: [Reaction] = [], displayKind: String? = nil,
        displayText: String? = nil, args: JSONValue? = nil
    ) {
        self.role = role
        self.text = text
        self.name = name
        self.context = context
        self.toolCallId = toolCallId
        self.timestamp = timestamp
        self.rowId = rowId
        self.reactions = reactions
        self.displayKind = displayKind
        self.displayText = displayText
        self.args = args
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        role = try container.decode(String.self, forKey: .role)
        let text = try? container.decodeIfPresent(String.self, forKey: .text)
        self.text = role == "user" ? text.map(InjectedContext.strip) : text
        name = try? container.decodeIfPresent(String.self, forKey: .name)
        context = try? container.decodeIfPresent(String.self, forKey: .context)
        toolCallId = try? container.decodeIfPresent(String.self, forKey: .toolCallId)
        timestamp = try? container.decodeIfPresent(Double.self, forKey: .timestamp)
        rowId = try? container.decodeIfPresent(Int.self, forKey: .rowId)
        let metadata = try? container.decodeIfPresent(JSONValue.self, forKey: .displayMetadata)
        reactions = Reaction.list(metadata?["reactions"])
        displayKind = try? container.decodeIfPresent(String.self, forKey: .displayKind)
        displayText = metadata?["display_text"]?.stringValue
        interrupted = metadata?["interrupted"]?.boolValue == true
        args = try? container.decodeIfPresent(JSONValue.self, forKey: .args)
    }

    private enum CodingKeys: String, CodingKey {
        case role, text, name, context, toolCallId, timestamp, rowId, displayKind, displayMetadata, args
    }
}

/// A turn the gateway was still running when the app attached: what the user asked and the
/// reply streamed so far.
struct InflightTurn: Equatable, Sendable {
    let user: String
    let assistant: String
    var displayKind: String? = nil
    var displayText: String? = nil
}

/// Everything a chat shows, built from history and then advanced by live gateway events.
public struct ThreadState: Equatable, Sendable, Codable {
    public private(set) var items: [TranscriptItem] = []
    /// The reply streaming in right now. It becomes an assistant item when the turn moves on or ends.
    public var draft: String { Silence.shownWhileStreaming(streamed) }
    private var streamed = "" {
        // Words that show stay shown as more come, so `draft`, which reads the whole reply, is
        // checked only until they do.
        didSet { showsWords = streamed.isEmpty ? false : showsWords || !draft.isEmpty }
    }
    /// Whether `draft` has words: cheap to ask for each word that arrives.
    private(set) var showsWords = false
    public private(set) var isRunning = false
    private var nextID = 0
    /// `items.count` when the current turn started, to tell whether the turn has replied yet.
    private(set) var turnStart = 0
    /// What the running turn is doing between messages. The chat changes its helpers too
    /// (`ChatThread+Helpers.swift`).
    public internal(set) var live = LiveActivity()
    /// Notices Hermes can replace or take back, by its key.
    private var keyedNotices: [String: Int] = [:]

    /// The hidden prompts in this chat (`GatewayTurn.hiddenKind`), newest last. Not cached.
    private(set) var hiddenPrompts: [String] = []
    /// Why the last turn ended without a whole reply, while nothing has followed it. Not cached:
    /// its actions mean something only on the gateway's live chat.
    public private(set) var failure: TurnFailure?
    /// The running turn's time so far (`ReplyClock`). Not cached: a relaunch can't follow it.
    var replyClock: ReplyClock?
    /// Events are being caught up on, not arriving live (`beginReplay(missed:)`). Not cached.
    var replayingEvents = false
    /// `replyTimes`, optional so caches written before it existed still load.
    var storedReplyTimes: [Int: ReplyTime]?

    private enum CodingKeys: String, CodingKey {
        case items, streamed = "draft", isRunning, nextID, turnStart, storedReplyTimes = "replyTimes"
    }

    public init() {}

    /// `kept`: background tasks' answers, which the gateway's history lacks, put back in time order.
    /// `todoState`: the to-do list Hermes kept for this chat; it means something only while the
    /// turn that made it runs.
    init(
        history: [HistoryMessage], running: Bool, inflight: InflightTurn? = nil, kept: [BackgroundResult] = [],
        todoState: JSONValue? = nil
    ) {
        var pending = kept.sorted { $0.date < $1.date }[...]
        for message in history {
            if let time = message.timestamp {
                while let next = pending.first, next.date.timeIntervalSince1970 <= time {
                    append(.background(task: next.task, result: next.result), date: next.date)
                    pending.removeFirst()
                }
            }
            switch message.role {
            case "user":
                if message.displayKind == GatewayTurn.hiddenKind, let text = message.text?.nonBlank {
                    noteHidden(text)
                }
                if let text = message.text?.nonBlank,
                    let content = GatewayTurn.content(text: text, kind: message.displayKind, title: message.displayText)
                {
                    append(content, rowID: message.rowId, reactions: message.reactions, date: message.date)
                }
            case "assistant":
                if let text = message.text?.nonBlank {
                    append(.assistant(text), rowID: message.rowId, reactions: message.reactions, date: message.date)
                }
                if message.interrupted { append(.notice(Self.stopped), date: message.date) }
            case "tool":
                var step = ToolStep(
                    id: message.toolCallId ?? "history-\(nextID)", name: message.name ?? "tool",
                    context: message.context ?? "", state: .done)
                step.readSpeech(args: message.args)
                step.readCommand(args: message.args)
                // History keeps no tool's result, so a message's receipt isn't known.
                addStep(step, args: message.args, state: .done, date: message.date)
            default:
                break
            }
        }
        for next in pending { append(.background(task: next.task, result: next.result), date: next.date) }
        isRunning = running
        turnStart = items.count
        if running, let inflight {
            // The running turn's prompt may not be in the stored history yet.
            if let user = inflight.user.nonBlank,
                let prompt = GatewayTurn.content(text: user, kind: inflight.displayKind, title: inflight.displayText)
            {
                if items.last?.content != prompt {
                    append(prompt)
                    turnStart = items.count
                }
            }
            streamed = inflight.assistant
            // An initializer doesn't run `didSet`.
            showsWords = !draft.isEmpty
        }
        if running, let todoState { live.restoreTodos(todoState) }
    }

    /// A hidden prompt: the model reads it and no chat shows it.
    mutating func noteHidden(_ text: String) {
        hiddenPrompts = Array((hiddenPrompts + [text]).suffix(20))
    }

    /// Whether the roster's preview of this chat is a hidden prompt: Hermes's preview is the newest
    /// message, hidden or not (`_latest_message_preview`), squeezed to one line and cut at 80.
    func isHiddenPreview(_ preview: String) -> Bool { hiddenPreviews.contains(preview) }

    /// The hidden prompts as the roster would preview them.
    var hiddenPreviews: [String] {
        hiddenPrompts.map { text in
            let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            let scalars = line.unicodeScalars
            let cut = scalars.count > 80 ? String(String.UnicodeScalarView(scalars.prefix(80))) + "..." : line
            return Contact.plainPreview(cut)
        }
    }

    /// Keeps only the last `limit` items, for the offline cache. A running turn is cut off.
    func trimmed(to limit: Int) -> ThreadState {
        var copy = self
        copy.failure = nil
        copy.items = Array(items.suffix(limit))
        copy.streamed = ""
        copy.isRunning = false
        copy.turnStart = copy.items.count
        copy.live = LiveActivity()
        copy.replyClock = nil
        copy.dropStaleReplyTimes()
        return copy
    }

    /// The gateway accepted a new turn without a local echo first (a steer that arrived too late).
    mutating func beginTurn() {
        failure = nil
        isRunning = true
        turnStart = items.count
    }

    /// Shows a message sent while the agent works. The turn keeps running and reads it as guidance.
    mutating func steerLocally(_ text: String) {
        sealDraft()
        append(.user(text))
    }

    /// Shows the user's message right away, before the gateway confirms the turn.
    mutating func sendLocally(_ text: String) {
        failure = nil
        sealDraft()
        append(.user(text))
        isRunning = true
        turnStart = items.count
    }

    /// Puts a turn's message where the turn began, for one sent from another device. Returns the
    /// item it made.
    @discardableResult
    mutating func insertPrompt(_ message: HistoryMessage, at index: Int) -> Int? {
        guard index <= items.count, let text = message.text?.nonBlank,
            let content = GatewayTurn.content(text: text, kind: message.displayKind, title: message.displayText)
        else { return nil }
        append(content, rowID: message.rowId, reactions: message.reactions, date: message.date ?? .now)
        let item = items.removeLast()
        items.insert(item, at: index)
        if index <= turnStart { turnStart += 1 }
        return item.id
    }

    /// Swaps a message shown from the gateway's queue for its stored row, which has its images and
    /// its row. Gone when the row turns out to be one no chat shows.
    mutating func replacePrompt(_ itemID: Int, with message: HistoryMessage) {
        guard let index = items.firstIndex(where: { $0.id == itemID }) else { return }
        items.remove(at: index)
        if index < turnStart { turnStart -= 1 }
        insertPrompt(message, at: index)
    }

    /// Shows a command you ran that answers with output instead of a turn.
    mutating func showCommand(_ text: String) {
        sealDraft()
        append(.user(text))
    }

    /// Drops `itemID` and everything after it: what an undo removed, when the gateway's copy
    /// can't be fetched.
    mutating func rewind(from itemID: Int) {
        guard let index = items.firstIndex(where: { $0.id == itemID }) else { return }
        items.removeSubrange(index...)
        failure = nil
        streamed = ""
        isRunning = false
        live.endTurn()
        replyClock = nil
        dropStaleReplyTimes()
        turnStart = items.count
    }

    /// A background task's answer joins the conversation without touching a running turn.
    mutating func addBackgroundResult(task: String, result: String) {
        sealDraft()
        append(.background(task: task, result: result))
    }

    mutating func addOutput(_ text: String) {
        sealDraft()
        append(.output(text))
    }

    mutating func addNotice(_ text: String) {
        sealDraft()
        append(.notice(text))
    }

    mutating func addNotice(simple: String, advanced: String) {
        sealDraft()
        append(.viewNotice(simple: simple, advanced: advanced))
    }

    /// Adds an answer to this turn's approvals line (`AnsweredApproval`), or starts one.
    mutating func addAnswered(_ answer: AnsweredApproval) {
        sealDraft()
        if let index = items.approvalsLineInTurn(from: isRunning ? turnStart : 0),
            case .approvals(let answers) = items[index].content
        {
            items[index].content = .approvals(answers + [answer])
        } else {
            append(.approvals([answer]))
        }
    }

    /// The failure card was dismissed or acted on.
    mutating func clearFailure() {
        failure = nil
    }

    mutating func endTurnLocally() {
        sealDraft()
        keepProgress()
        finishSteps(as: .failed)
        isRunning = false
        live.endTurn()
        replyClock = nil
    }

    /// The line for a call that came up and lasted `seconds`, in at once. While a turn runs it
    /// goes before the turn's rows, after your words: it can't cut the reply in two, and its draft
    /// isn't sealed, as a notice's is.
    mutating func addVoiceCall(seconds: Int) {
        append(.voiceCall(seconds: seconds))
        guard isRunning else {
            turnStart = items.count
            return
        }
        let at = min(turnStart, items.count - 1)
        items.insert(items.removeLast(), at: at)
        turnStart = at + 1
    }

    /// Applies one gateway event for this chat's session, arrived `now`. Unknown events are ignored.
    mutating func apply(_ event: GatewayEvent, at now: Date = .now) {
        let payload = event.payload
        time(event, at: now)
        switch event.type {
        case "message.start":
            // A turn Hermes started itself may say why, for a viewer that didn't submit it.
            if let kind = payload["display_kind"]?.stringValue,
                let title = payload["display_text"]?.stringValue?.nonBlank,
                let text = payload["text"]?.stringValue?.nonBlank,
                let content = GatewayTurn.content(text: text, kind: kind, title: title)
            {
                sealDraft()
                append(content)
            }
            if !isRunning { turnStart = items.count }
            isRunning = true
            failure = nil
        case "message.delta":
            if let text = payload["text"]?.stringValue { streamed += text }
            live.moveOn()
        case "message.interim":
            sealDraft()
            if payload["already_streamed"]?.boolValue != true, let text = payload["text"]?.stringValue?.nonBlank {
                append(.assistant(text))
            }
        case "tool.start":
            sealDraft()
            live.moveOn()
            var step = ToolStep(
                id: payload["tool_id"]?.stringValue ?? "tool-\(nextID)",
                name: payload["name"]?.stringValue ?? "tool",
                context: payload["context"]?.stringValue ?? "",
                state: .running)
            step.readSpeech(args: payload["args"])
            step.readCommand(args: payload["args"])
            addStep(step, args: payload["args"])
        case "tool.progress":
            updateStep(payload)
        case "tool.complete":
            completeStep(payload)
        case "message.complete":
            let began = turnStart
            complete(payload)
            finishReplyTime(since: began, at: now)
        case "error":
            if let message = payload["message"]?.stringValue?.nonBlank { addNotice(message) }
        case "notification.show":
            show(payload)
        case "notification.clear":
            clearNotice(payload)
        case "plugin.card":
            // Never a turn: Hermes writes it between them, so it changes nothing about the running one.
            if let card = PluginCard(event: payload) { append(.pluginCard(card)) }
        case "message.reaction":
            receiveReaction(payload)
        default:
            if event.type == "status.update", LiveActivity.isFallback(payload),
                let text = payload["text"]?.stringValue?.nonBlank
            {
                append(.notice(text))
            }
            applyLive(event)
        }
    }

    /// Hermes can send a helper to the background and end the turn, so helpers are followed with
    /// no turn running; then one that finishes has nothing left to show. All else needs a turn.
    private mutating func applyLive(_ event: GatewayEvent) {
        if event.type.hasPrefix("subagent.") {
            live.apply(event)
            if !isRunning { live.dropFinishedHelpers() }
        } else if isRunning {
            live.apply(event)
        }
    }

    // MARK: - Notices from Hermes

    /// Hermes's own notices sit above a streaming reply, so they don't split it in two.
    private mutating func show(_ payload: JSONValue) {
        guard let text = payload["text"]?.stringValue?.nonBlank else { return }
        let key = payload["key"]?.stringValue
        if let key, let id = keyedNotices[key], let index = items.firstIndex(where: { $0.id == id }) {
            items[index].content = .notice(text)
            return
        }
        append(.notice(text))
        if let key { keyedNotices[key] = nextID - 1 }
    }

    private mutating func clearNotice(_ payload: JSONValue) {
        guard let key = payload["key"]?.stringValue, let id = keyedNotices.removeValue(forKey: key),
            let index = items.firstIndex(where: { $0.id == id })
        else { return }
        items.remove(at: index)
        if index < turnStart { turnStart -= 1 }
    }

    // MARK: - Turn handling

    private mutating func complete(_ payload: JSONValue) {
        let status = payload["status"]?.stringValue ?? "complete"
        let text = payload["text"]?.stringValue?.nonBlank
        let failed = status == "error" || status == "failed"
        failure = nil
        if failed {
            // Hermes says when `text` is the reply so far (`partial`), kept so Carry On can go on
            // from it; otherwise it's Hermes's account of the failure, and what streamed is a
            // fragment.
            let partial = payload["partial"]?.boolValue == true
            if partial, !streamed.isEmpty {
                sealDraft()
            } else if partial, let text, !turnHasReply {
                streamed = ""
                append(.assistant(text))
            } else {
                streamed = ""
            }
            let error = payload["error"]?.stringValue?.nonBlank
            append(.notice((partial ? error : text ?? error) ?? String(localized: "The reply failed.")))
            failure = TurnFailure(failed: payload, noticeID: nextID - 1)
        } else if !streamed.isEmpty {
            // A reconnect can leave only the tail of what streamed. On a finished turn, Hermes's
            // `text` is the last stretch (`final_response`), so a tail that is its suffix is
            // replaced — unless that text also holds a line already sealed earlier in the turn.
            if status == "complete", let text { streamed = lastStretch(streamed, complete: text) }
            sealDraft()
        } else if let text, takesCompletion(text, status: status) {
            // Providers that don't stream send the whole reply here. After a truncated re-attach
            // the last stretch may also arrive only here, with earlier lines already sealed.
            append(.assistant(text))
        }
        keepProgress()
        switch status {
        case "interrupted":
            // Carry On only once it said something, and not when whoever stopped it goes on
            // with it themselves (`paused`).
            let saidSomething = turnHasReply
            append(.notice(Self.stopped))
            if saidSomething, payload["paused"]?.boolValue != true { failure = .stopped(noticeID: nextID - 1) }
        case "partial":
            append(.notice(String(localized: "The reply may be incomplete.")))
            failure = TurnFailure(noticeID: nextID - 1, reason: .cutOff)
        default:
            break
        }
        finishSteps(as: status == "complete" ? .done : .failed)
        isRunning = false
        // Stop ends the reply, not helpers working in the background: Hermes stops only the
        // turn's own, and says so for each (`ChatThread.helpersAfterStop()`).
        live.endTurn(keepsRunningHelpers: status == "complete" || status == "interrupted")
        turnStart = items.count
    }

    private var turnHasReply: Bool {
        items[min(turnStart, items.count)...].contains {
            if case .assistant = $0.content { return true }
            return false
        }
    }

    /// The last stretch of a finished turn: `complete` when what streamed is a proper suffix of
    /// it and no earlier sealed reply of this turn is inside it; otherwise what streamed.
    private func lastStretch(_ streamed: String, complete text: String) -> String {
        let streamedEnd = Self.withoutTrailingWhitespace(streamed)
        let textEnd = Self.withoutTrailingWhitespace(text)
        guard textEnd.count > streamedEnd.count, textEnd.hasSuffix(streamedEnd), !earlierReply(in: text) else {
            return streamed
        }
        return text
    }

    private static func withoutTrailingWhitespace(_ text: String) -> String {
        var end = text.endIndex
        while end > text.startIndex {
            let previous = text.index(before: end)
            let character = text[previous]
            guard character.isWhitespace || character.isNewline else { break }
            end = previous
        }
        return String(text[..<end])
    }

    /// Whether a completion with nothing streaming should add its text: a turn with no reply yet,
    /// or a finished turn whose last stretch is not already on screen and does not repeat a line
    /// sealed earlier.
    private func takesCompletion(_ text: String, status: String) -> Bool {
        if !turnHasReply { return true }
        guard status == "complete", !turnHasAssistant(text), !earlierReply(in: text) else { return false }
        return true
    }

    private func earlierReply(in text: String) -> Bool {
        items[min(turnStart, items.count)...].contains {
            guard case .assistant(let said) = $0.content else { return false }
            let trimmed = said.trimmingCharacters(in: .whitespacesAndNewlines)
            return !trimmed.isEmpty && text.contains(trimmed)
        }
    }

    private func turnHasAssistant(_ text: String) -> Bool {
        items[min(turnStart, items.count)...].contains { $0.content == .assistant(text) }
    }

    /// After a full load, join the held draft `H` with the replayed reply so far `T` only when
    /// they overlap. The replay runs to the present, so `T` inside `H` is honest only when `T` is
    /// `H`'s ending and at least 12 characters (trailing whitespace ignored on both): then the
    /// held draft stays. A shorter `T`, or one that sits elsewhere in `H`, falls through. `T`
    /// starting inside `H` or at its end joins `H` with what `T` adds, when that overlap is at
    /// least 12 characters, or when `T` starts with all of `H`. With no overlap of 12 the result
    /// is `T` alone: a gap cannot be bridged, and completion repairs a tail.
    mutating func keepReplySoFar(from earlier: ThreadState) {
        guard isRunning else { return }
        let held = earlier.draft
        let replayed = draft
        guard !held.isEmpty, !replayed.isEmpty else { return }
        if replayed.count >= 12,
            Self.withoutTrailingWhitespace(held).hasSuffix(Self.withoutTrailingWhitespace(replayed))
        {
            streamed = held
            return
        }
        let overlap = Self.overlap(of: held, with: replayed)
        if overlap >= 12 || (overlap == held.count && replayed.hasPrefix(held)) {
            streamed = held + String(replayed.dropFirst(overlap))
        }
    }

    /// The longest suffix of `held` that is a prefix of `replayed`.
    private static func overlap(of held: String, with replayed: String) -> Int {
        let limit = min(held.count, replayed.count)
        guard limit > 0 else { return 0 }
        for count in stride(from: limit, through: 1, by: -1) {
            if held.suffix(count) == replayed.prefix(count) { return count }
        }
        return 0
    }

    /// The turn's to-do list and the helpers that finished, kept in the transcript. Helpers still
    /// running stay live.
    private mutating func keepProgress() {
        let todos = live.countedTodos
        let helpers = live.helpers.filter { $0.status != .running }
        if !todos.isEmpty || !helpers.isEmpty { append(.progress(todos: todos, helpers: helpers)) }
    }

    private mutating func sealDraft() {
        if let text = streamed.nonBlank { append(.assistant(text)) }
        streamed = ""
    }

    /// Anything that isn't from history is happening now.
    private mutating func append(
        _ content: TranscriptItem.Content, rowID: Int? = nil, reactions: [Reaction] = [], date: Date? = .now
    ) {
        var content = content
        if case .assistant(let text) = content {
            // A Bot choosing not to reply leaves no bubble, live or from history.
            if Silence.isMarker(text) { return }
            content = .assistant(Silence.withoutClosingMarker(text))
        }
        items.append(TranscriptItem(id: nextID, content: content, rowID: rowID, reactions: reactions, date: date))
        nextID += 1
    }

    /// Shows a message's reactions; `rowID` fills in the store row of a message that arrived live.
    mutating func setReactions(_ reactions: [Reaction], rowID: Int? = nil, on itemID: Int) {
        guard let index = items.firstIndex(where: { $0.id == itemID }) else { return }
        items[index].reactions = reactions
        if let rowID { items[index].rowID = rowID }
    }

    /// The message the gateway means by the newest of `role` (`newest_role`, and where
    /// `react_to_message` aims by default), when it's one that takes a reaction. `nil` when the
    /// gateway's newest row of that role is something else, such as a card after your message.
    func newestIndex(of role: String) -> Int? {
        let index =
            role == "user" ? items.lastIndex(where: \.isUserRow) : items.lastIndex(where: { $0.reactionRole == role })
        guard let index, items[index].reactionRole == role else { return nil }
        return index
    }

    /// The Bot reacted (`message.reaction`), or took its reaction back: the event carries the
    /// message's whole list. A message that arrived live has no row yet. The Bot reacts to the
    /// newest message of a kind unless told otherwise (`messages_back`, an explicit row), so a
    /// message without a row takes the event's only when that's certain: it's the newest of its
    /// role, and the only one without a row. A wrong row would aim Edit and later reactions at
    /// another message. Anything else waits for the chat's next load.
    private mutating func receiveReaction(_ payload: JSONValue) {
        guard let rowID = payload["row_id"]?.intValue else { return }
        let reactions = Reaction.list(payload["reactions"])
        if let index = items.firstIndex(where: { $0.rowID == rowID }) {
            items[index].reactions = reactions
            return
        }
        let role = payload["role"]?.stringValue == "assistant" ? "assistant" : "user"
        guard let index = newestIndex(of: role), items[index].rowID == nil,
            items.lazy.filter({ $0.reactionRole == role && $0.rowID == nil }).count == 1
        else { return }
        items[index].reactions = reactions
        items[index].rowID = rowID
    }

    // MARK: - Tool steps

    /// Consecutive tool calls join the activity item right before them. A message to other Bots is
    /// a line of its own.
    private mutating func addStep(
        _ step: ToolStep, args: JSONValue? = nil, state: ToolStep.State = .running, date: Date? = .now
    ) {
        if step.name == BotAsk.toolName, var ask = BotAsk(id: step.id, args: args) {
            ask.state = state
            append(.botAsk(ask), date: date)
            return
        }
        if case .activity(var steps) = items.last?.content {
            steps.append(step)
            items[items.count - 1].content = .activity(steps)
        } else {
            append(.activity([step]), date: date)
        }
    }

    private mutating func updateStep(_ payload: JSONValue) {
        var progress = payload["message"]?.stringValue?.nonBlank
        if progress == nil, case .number(let percent) = payload["percent"] { progress = "\(Int(percent))%" }
        withStep(payload) { $0.progress = progress }
    }

    private mutating func completeStep(_ payload: JSONValue) {
        if let id = payload["tool_id"]?.stringValue,
            let index = items.lastIndex(where: { if case .botAsk(let ask) = $0.content { ask.id == id } else { false } }
            ),
            case .botAsk(var ask) = items[index].content
        {
            ask.read(result: payload["result"])
            items[index].content = .botAsk(ask)
            return
        }
        var questionTimedOut = false
        withStep(payload) { step in
            // The Webapp's `clarify.settled` doesn't say why, but the question's own result does.
            questionTimedOut = step.name == "clarify" && payload["result"]?["outcome"]?.stringValue == "timed_out"
            let result = payload["result"]?.unwrappingObjectString
            let failed = Self.failed(result)
            step.state = failed ? .failed : .done
            step.summary = payload["summary"]?.stringValue?.nonBlank
            step.progress = nil
            if case .number(let seconds) = payload["duration_s"] { step.duration = seconds }
            if !failed { step.readSpeech(args: payload["args"], result: result) }
            step.readCommand(args: payload["args"], result: result)
        }
        if questionTimedOut { addQuestionTimedOut() }
    }

    static let questionTimedOut = String(
        localized: "Nobody answered the question in time, so the Bot went on without it.")

    /// The line under a turn you stopped.
    static let stopped = String(localized: "Stopped")

    /// Changes every tool step shown, for `keepLiveDetails(from:)`.
    mutating func changeSteps(_ change: (inout ToolStep) -> Void) {
        for index in items.indices {
            guard case .activity(let steps) = items[index].content else { continue }
            var changed = steps
            for step in changed.indices { change(&changed[step]) }
            if changed != steps { items[index].content = .activity(changed) }
        }
    }

    /// Puts a notice right after `itemID`, for `keepLiveDetails(from:)`.
    mutating func insertNotice(_ text: String, after itemID: Int) {
        insert(.notice(text), after: itemID)
    }

    /// Puts `content` right after `itemID`, dated as it by default; nothing if it isn't there.
    mutating func insert(_ content: TranscriptItem.Content, after itemID: Int, date: Date? = nil) {
        guard let index = items.firstIndex(where: { $0.id == itemID }) else { return }
        append(content, date: date ?? items[index].date)
        items.insert(items.removeLast(), at: index + 1)
        if index < turnStart { turnStart += 1 }
    }

    /// Once, whether the withdrawn card (legacy dialect) or the question's result said it first.
    mutating func addQuestionTimedOut() {
        if items.last?.content != .notice(Self.questionTimedOut) { addNotice(Self.questionTimedOut) }
    }

    /// The gateway's rule for a call the user must see failed (`_tool_result_needs_user`):
    /// `terminal` reports a failed command as a non-zero `exit_code` with no error string.
    static func failed(_ result: JSONValue?) -> Bool {
        guard let result else { return false }
        if result["success"]?.boolValue == false || result["ok"]?.boolValue == false { return true }
        if result["error"]?.stringValue?.nonBlank != nil { return true }
        if let code = result["exit_code"]?.intValue, code != 0 { return true }
        return false
    }

    private mutating func withStep(_ payload: JSONValue, _ change: (inout ToolStep) -> Void) {
        guard let id = payload["tool_id"]?.stringValue else { return }
        for index in items.indices.reversed() {
            guard case .activity(var steps) = items[index].content,
                let stepIndex = steps.firstIndex(where: { $0.id == id })
            else { continue }
            change(&steps[stepIndex])
            items[index].content = .activity(steps)
            return
        }
    }

    /// When a turn ends, no step can still be running.
    private mutating func finishSteps(as state: ToolStep.State) {
        for index in items.indices {
            if case .botAsk(var ask) = items[index].content, ask.state == .running {
                ask.state = state
                items[index].content = .botAsk(ask)
                continue
            }
            guard case .activity(var steps) = items[index].content, steps.contains(where: { $0.state == .running })
            else { continue }
            for step in steps.indices where steps[step].state == .running {
                steps[step].state = state
                steps[step].progress = nil
            }
            items[index].content = .activity(steps)
        }
    }
}

extension String {
    /// `nil` for empty or whitespace-only strings.
    var nonBlank: String? {
        trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : self
    }
}

extension TranscriptItem.Content {
    /// The line over a routine's output: "From the routine “Morning brief”".
    public static func routineLabel(_ name: String) -> String { GatewayTurn.fromRoutine(name) }
}
