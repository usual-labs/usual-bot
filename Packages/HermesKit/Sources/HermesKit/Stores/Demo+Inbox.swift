#if DEBUG
    import Foundation

    /// The demo's Inbox: three results across Atlas and Ops, one unread. Nothing leaves the device;
    /// a reply gets a made-up answer.
    @MainActor
    final class DemoInbox: InboxBackend {
        private var results: [InboxResult]
        private var transcripts: [String: [HistoryMessage]]

        init(now: Date) {
            let hours = { (count: Double) in now.addingTimeInterval(count * 3600) }
            let papers =
                "Two worth reading:\n\n1. **Faster HNSW rebuilds**: cuts index rebuild time by half.\n2. **Filtered search without a second index**: fits how we filter by team."
            let quiet =
                "Nothing new worth your time today. One survey of quantization methods, but it covers what we already use."
            let restored = "Restored 2.3 GB in 4 minutes. All 48 tables open and the row counts match production."
            results = [
                InboxResult(
                    profile: "atlas", sessionID: "papers-1", routineID: "papers",
                    routineName: "New papers on vector search", delivered: hours(-4), preview: papers, unread: true),
                InboxResult(
                    profile: "atlas", sessionID: "papers-0", routineID: "papers",
                    routineName: "New papers on vector search", delivered: hours(-28), preview: quiet, unread: false),
                InboxResult(
                    profile: "ops", sessionID: "backups-1", routineID: "backups",
                    routineName: "Verify last night's backups", delivered: hours(-41), preview: restored,
                    unread: false),
            ]
            let ask = "Find new papers on vector search from the last day."
            transcripts = [
                "papers-1": [HistoryMessage(role: "user", text: ask), HistoryMessage(role: "assistant", text: papers)],
                "papers-0": [HistoryMessage(role: "user", text: ask), HistoryMessage(role: "assistant", text: quiet)],
                "backups-1": [
                    HistoryMessage(role: "user", text: "Restore last night's database backup to the scratch server."),
                    HistoryMessage(role: "assistant", text: "\(restored)\nMEDIA:\(Demo.chartPath)"),
                ],
            ]
        }

        /// What the demo starts with, without waiting.
        var all: [InboxResult] { results }

        func list(profile: String) async throws -> [InboxResult]? {
            results.filter { $0.profile == profile }
        }

        func mark(_ result: InboxResult, read: Bool) async throws {
            if let index = results.firstIndex(where: { $0.id == result.id }) { results[index].unread = !read }
        }

        func messages(of result: InboxResult) async throws -> [HistoryMessage] {
            transcripts[result.sessionID] ?? []
        }

        func attach(_ result: InboxResult) async throws -> BotChat.Opened {
            BotChat.Opened(
                sessionID: result.sessionID, history: transcripts[result.sessionID] ?? [], running: false,
                historyOmitted: false)
        }

        func submit(_ text: String, sessionID: String) async throws -> String? {
            // sleep-ok: a Bot takes a moment, so the reply shows as running first.
            try await Task.sleep(for: .milliseconds(1200))
            let answer = "Picking this up from the run. I'll look into it and tell you here."
            transcripts[sessionID, default: []] += [
                HistoryMessage(role: "user", text: text), HistoryMessage(role: "assistant", text: answer),
            ]
            return answer
        }

        func detach(sessionID: String) async {}
    }

    extension AppModel {
        /// The demo's Inbox, on either made-up gateway: the Home gateway's Bots have an empty one.
        func showDemoInbox(now: Date) {
            let demo = DemoInbox(now: now)
            inbox = makeInbox(demo)
            let profiles = Set(routineGroups.map(\.list.profile))
            inbox.adopt(demo.all.filter { profiles.contains($0.profile) }, profiles: profiles)
            for group in routineGroups { group.list.offersInbox = true }
        }
    }
#endif
