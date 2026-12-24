import Foundation

extension ThreadState {
    /// This transcript, just loaded from the gateway, takes over what `earlier` showed live and the
    /// gateway doesn't send back: a call's time, result and failure (`session.resume` sends a tool
    /// row's arguments only), each reply's time (`ReplyTime`), and a Stopped line where the turn closed on a row it hides. `earlier`
    /// is the transcript it replaces, on screen or from the offline cache. Only what matches goes
    /// across: the same call, or a Stopped line after the same message or call.
    mutating func keepLiveDetails(from earlier: ThreadState) {
        var seen: [String: ToolStep] = [:]
        for item in earlier.items {
            guard case .activity(let steps) = item.content else { continue }
            for step in steps where step.state != .running && Self.isCallID(step.id) { seen[step.id] = step }
        }
        if !seen.isEmpty {
            changeSteps { step in
                if let live = seen[step.id] { step.keep(from: live) }
            }
        }
        for index in earlier.items.indices where earlier.items[index].content == .notice(Self.stopped) {
            guard let anchor = earlier.anchor(before: index), let itemID = find(anchor), !isStopped(after: itemID)
            else { continue }
            insertNotice(Self.stopped, after: itemID)
        }
        keepVoiceCalls(from: earlier)
        keepCallAfterTurn(from: earlier)
        keepReplyTimes(from: earlier)
    }

    /// The app's own lines for calls (`voiceCall`), which history doesn't have, after what they
    /// followed, past other calls' lines already put back there. One with nothing before it
    /// history has is dropped: an earlier page of history could come in ahead of it.
    private mutating func keepVoiceCalls(from earlier: ThreadState) {
        for index in earlier.items.indices {
            let item = earlier.items[index]
            guard case .voiceCall = item.content, let anchor = earlier.anchor(before: index),
                var after = find(anchor)
            else { continue }
            // Past the lines already back after the same item: calls keep their order.
            while let at = items.firstIndex(where: { $0.id == after }), at + 1 < items.count,
                case .voiceCall = items[at + 1].content
            {
                after = items[at + 1].id
            }
            insert(item.content, after: after, date: item.date)
        }
    }

    /// What a Stopped line came after: a call, or a message.
    private enum Anchor {
        case call(String)
        case message(ReturnPoint)
    }

    /// The item before `index`, past the turn's kept to-do list, that history has too.
    private func anchor(before index: Int) -> Anchor? {
        var index = index - 1
        while index >= 0, items[index].isKeptAcross { index -= 1 }
        guard index >= 0 else { return nil }
        if case .activity(let steps) = items[index].content {
            return steps.last.map(\.id).flatMap { Self.isCallID($0) ? .call($0) : nil }
        }
        return ReturnPoint(items[index]).map(Anchor.message)
    }

    private func find(_ anchor: Anchor) -> TranscriptItem.ID? {
        switch anchor {
        case .call(let id):
            items.last { item in
                if case .activity(let steps) = item.content { steps.contains { $0.id == id } } else { false }
            }?.id
        case .message(let point):
            point.find(in: items)
        }
    }

    /// Whether the turn `itemID` belongs to already says it was stopped, before the next prompt.
    private func isStopped(after itemID: TranscriptItem.ID) -> Bool {
        guard let index = items.firstIndex(where: { $0.id == itemID }) else { return false }
        for item in items[(index + 1)...] {
            if item.content == .notice(Self.stopped) { return true }
            if case .user = item.content { return false }
        }
        return false
    }

    /// The gateway's ID for a call, not one this app numbered (`tool-3`, `history-12`), which would
    /// name another call in another load.
    private static func isCallID(_ id: String) -> Bool {
        !id.hasPrefix("tool-") && !id.hasPrefix("history-")
    }
}

extension TranscriptItem {
    /// A turn's kept to-do list, or a call's line: what an anchor looks past.
    fileprivate var isKeptAcross: Bool {
        switch content {
        case .progress, .voiceCall: true
        default: false
        }
    }
}

extension ToolStep {
    /// What the call showed live that history leaves out.
    fileprivate mutating func keep(from live: ToolStep) {
        if live.state == .failed { state = .failed }
        duration = duration ?? live.duration
        summary = summary ?? live.summary
        output = output ?? live.output
        exitCode = exitCode ?? live.exitCode
        audioFiles = audioFiles ?? live.audioFiles
    }
}
