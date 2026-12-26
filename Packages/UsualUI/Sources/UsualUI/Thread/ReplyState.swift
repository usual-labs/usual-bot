import HermesKit

/// What the Mac header says a running reply is doing: a closed set, each at most three words, so
/// nothing the model or a tool wrote can reach it. Not the reasoning (`live.thought`), and not
/// Hermes's wait line (`live.status`), whose words after its fixed start are the provider's or the
/// error's. One switch (`words`) turns them into text.
enum ReplyState: Equatable {
    case typing, thinking, waiting, summarising, needsYou
    case tool(Tool)

    enum Tool: Equatable {
        case read, edit, run, search, web, phone, other
    }

    /// `false`: every tool is "Working", the other choice the owner was weighing (December 2026).
    static let namesTools = true

    var words: String {
        switch self {
        case .typing: String(localized: "Typing")
        case .thinking: String(localized: "Thinking")
        case .waiting: String(localized: "Waiting")
        case .summarising: String(localized: "Summarising the chat")
        case .needsYou: String(localized: "Waiting on you")
        case .tool where !Self.namesTools: String(localized: "Working")
        case .tool(.read): String(localized: "Reading")
        case .tool(.edit): String(localized: "Editing")
        case .tool(.run): String(localized: "Running a command")
        case .tool(.search): String(localized: "Searching")
        case .tool(.web): String(localized: "Browsing the web")
        case .tool(.phone): String(localized: "Asking your iPhone")
        case .tool(.other): String(localized: "Using a tool")
        }
    }

    /// `needsYou`: a card waits for an answer (`ChatThread.activity`).
    nonisolated static func of(_ state: ThreadState, needsYou: Bool = false) -> ReplyState {
        if needsYou { return .needsYou }
        if !state.draft.isEmpty { return .typing }
        if state.live.isCompressing { return .summarising }
        if state.live.status != nil { return .waiting }
        // A step still running, though the helpers' or the to-do list's line came after it.
        for item in state.items.reversed() {
            if case .user = item.content { break }
            if case .activity(let steps) = item.content, let step = steps.last(where: { $0.state == .running }) {
                return .tool(Tool(step.name))
            }
        }
        return .thinking
    }
}

extension ReplyState.Tool {
    nonisolated init(_ name: String) {
        switch ActivitySummary.category(of: name) {
        case .read: self = .read
        case .edit: self = .edit
        case .run: self = .run
        case .search: self = .search
        case .web: self = .web
        case .other: self = name.hasPrefix("mobile_") ? .phone : .other
        }
    }
}
