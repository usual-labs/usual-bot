import HermesKit

extension TranscriptItem {
    /// What a Bot did on the way to a reply rather than said: tool steps, its to-do list and
    /// helpers, the approvals you answered, and Hermes's notices about a background command or
    /// helpers. Only the Advanced view shows these (`AppPreferences.advancedViewKey`); messages,
    /// Bot-to-Bot talk and routines' output stay. A command's notice holds the command and its raw
    /// output. Hermes starts a turn with it, and the Bot's reply usually says what happened, though
    /// that turn can end with no reply.
    var isToolActivity: Bool {
        switch content {
        case .activity, .progress, .approvals: true
        case .result(_, let detail): Self.isProcessNotice(detail) || HelperReport.parse(detail) != nil
        default: false
        }
    }

    /// How Hermes starts a background process's notice (`format_process_notification`), for every
    /// outcome. The watch notices are about a process too.
    private static let processNoticeStarts = [
        "Background process ", "Watch patterns disabled for process ", "Watch-pattern overflow:",
        "Watch-pattern notifications resumed.",
    ]

    /// Also a notice in a shape `ProcessReport` doesn't read. One stored as `internal_notification`
    /// keeps its brackets: a heartbeat (`[Background process …`) and the watch notices
    /// (`[IMPORTANT: Watch patterns disabled …`).
    private static func isProcessNotice(_ detail: String) -> Bool {
        var text = Substring(detail)
        if text.hasPrefix("[IMPORTANT: ") {
            text = text.dropFirst("[IMPORTANT: ".count)
        } else if text.hasPrefix("[") {
            text = text.dropFirst()
        }
        return processNoticeStarts.contains { text.hasPrefix($0) }
    }
}

extension [TranscriptItem] {
    /// Background commands that failed with no reply after them: the Simple view keeps each as one
    /// plain line (`ResultLine`), as Hermes can end a notice's turn without the Bot saying anything,
    /// and hiding it left no trace of the failure. One whose turn is still `running` waits, as its
    /// reply may be coming.
    func unansweredFailures(running: Bool) -> Set<Int> {
        var kept: Set<Int> = []
        for (index, item) in enumerated() {
            guard case .result(_, let detail) = item.content, ProcessReport.parse(detail)?.outcome == .failed else {
                continue
            }
            if let next = self[(index + 1)...].first(where: { !$0.isToolActivity }) {
                if case .assistant = next.content { continue }
                kept.insert(item.id)
            } else if !running {
                kept.insert(item.id)
            }
        }
        return kept
    }
}

extension TranscriptItem {
    /// Whether a view leaves this out: tool activity in the Simple view, unless it's `kept`
    /// (`unansweredFailures(running:)`).
    func isHidden(showingTools: Bool, keeping kept: Set<Int>) -> Bool {
        !showingTools && isToolActivity && !kept.contains(id)
    }
}
