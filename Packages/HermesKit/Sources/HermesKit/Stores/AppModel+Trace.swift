import Foundation

extension AppModel {
    /// You tapped a notification about `chat`: the time until it's ready is a `resume`, as coming
    /// back to the app is.
    public func notificationOpened(_ chat: Contact.ID, kind: String?) {
        Trace.event(
            "notification.opened",
            Trace.fields("chat=\(Trace.tag(chat))", kind.map { "kind=\($0)" } ?? "", "link=\(link.traceName)"))
        resumedAt = resumedAt ?? .now
    }

    /// A chat finished opening. The one on screen, after you came back, ends the `resume`.
    func traceOpened(_ id: Contact.ID) {
        // The first chat ready on screen since launch: the end of a cold launch.
        if isShown(id) {
            Trace.first(
                "launch.chat_ready", "ready=\(threads[id]?.isAttached == true) since_exec_ms=\(Diagnostics.sinceExec)")
        }
        guard let resumedAt, isShown(id) else { return }
        self.resumedAt = nil
        Trace.event(
            "resume.ready",
            "chat=\(Trace.tag(id)) ms=\(Trace.milliseconds(since: resumedAt)) ready=\(threads[id]?.isAttached == true)")
    }
}

extension AppModel.Link {
    var traceName: String {
        switch self {
        case .connecting: "connecting"
        case .online: "online"
        case .offline: "offline"
        }
    }

    public var isOnline: Bool {
        if case .online = self { return true }
        return false
    }
}

extension AppModel {
    /// For diagnostics' samples: chats loaded on this device, and their messages and other rows.
    public var loadedRows: (chats: Int, rows: Int) {
        (threads.count, threads.values.reduce(0) { $0 + $1.state.items.count })
    }

    /// For diagnostics' samples: what the model holds that could grow the longer the app runs.
    /// Counts only.
    public var heldCounts: String {
        Trace.fields(
            "read_work=\(readSync.workCount)", "early_sessions=\(earlyEvents.count)",
            "early_events=\(earlyEvents.values.reduce(0) { $0 + $1.count })")
    }
}

extension AppModel {
    /// The person says this felt slow (Help › Mark a Slow Moment, or its shortcut on iPhone): a
    /// line with what's on screen, while diagnostics record. Returns whether it was noted.
    @discardableResult public func markSlowMoment() -> Bool {
        guard Diagnostics.isRecording else { return false }
        Diagnostics.mark()
        markedMoments += 1
        return true
    }
}
