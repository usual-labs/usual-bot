import Foundation
import Testing

@testable import HermesKit

/// A call that came up leaves one line in its chat ("Voice call · 1:12"): the app's own, kept
/// across a reload of the gateway's history and in the offline cache, never the gateway's.
@MainActor
struct VoiceCallLineTests {
    private func event(_ type: String, _ payload: JSONValue = [:]) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "live-1", seq: nil, payload: payload)
    }

    private func calls(_ state: ThreadState) -> [Int] {
        state.items.compactMap { item in
            if case .voiceCall(let seconds) = item.content { return seconds }
            return nil
        }
    }

    private var answered: ThreadState {
        ThreadState(
            history: [
                HistoryMessage(role: "user", text: "What's on today?", timestamp: 100),
                HistoryMessage(role: "assistant", text: "Two meetings.", timestamp: 101),
            ], running: false)
    }

    @Test func aCallBetweenTurnsGoesInAtOnce() {
        var state = answered
        state.addVoiceCall(seconds: 72)
        #expect(state.items.last?.content == .voiceCall(seconds: 72))
        #expect(calls(state) == [72])
    }

    @Test func aCallDuringAReplyGoesInBeforeItAndLeavesItsWordsWhole() {
        var state = answered
        state.apply(event("message.start"))
        state.apply(event("message.delta", ["text": "Your first meeting"]))
        state.addVoiceCall(seconds: 72)
        // In at once, and the reply's words aren't sealed into a bubble of their own.
        #expect(calls(state) == [72])
        #expect(state.draft == "Your first meeting")
        state.apply(event("message.delta", ["text": " is at ten."]))
        state.apply(event("message.complete", ["status": "complete"]))
        #expect(
            state.items.map(\.content).suffix(2) == [
                .voiceCall(seconds: 72), .assistant("Your first meeting is at ten."),
            ])
    }

    @Test func aCallDuringYourTurnGoesInAfterYourWords() {
        var state = answered
        state.sendLocally("And tomorrow?")
        state.addVoiceCall(seconds: 5)
        #expect(state.items.map(\.content).suffix(2) == [.user("And tomorrow?"), .voiceCall(seconds: 5)])
        state.endTurnLocally()
        #expect(calls(state) == [5])
    }

    /// Rewound past it, the line goes with what it followed, and no later turn brings it back.
    @Test func aRewindTakesTheLineAndNothingBringsItBack() throws {
        var state = answered
        state.sendLocally("And tomorrow?")
        state.addVoiceCall(seconds: 5)
        let asked = try #require(state.items.first { $0.content == .user("And tomorrow?") }).id
        state.rewind(from: asked)
        #expect(calls(state).isEmpty)
        state.sendLocally("And on Friday?")
        state.endTurnLocally()
        #expect(calls(state).isEmpty)
    }

    @Test func aReloadKeepsTheLineAfterWhatItFollowed() {
        var live = answered
        live.addVoiceCall(seconds: 72)
        live.addVoiceCall(seconds: 9)
        var loaded = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "What's on today?", timestamp: 100),
                HistoryMessage(role: "assistant", text: "Two meetings.", timestamp: 101),
                HistoryMessage(role: "user", text: "Thanks", timestamp: 200),
            ], running: false)
        loaded.keepLiveDetails(from: live)
        #expect(
            loaded.items.map(\.content) == [
                .user("What's on today?"), .assistant("Two meetings."), .voiceCall(seconds: 72),
                .voiceCall(seconds: 9), .user("Thanks"),
            ])
        // Loaded again from that, it's still once.
        var again = ThreadState(
            history: [
                HistoryMessage(role: "user", text: "What's on today?", timestamp: 100),
                HistoryMessage(role: "assistant", text: "Two meetings.", timestamp: 101),
            ], running: false)
        again.keepLiveDetails(from: loaded)
        #expect(calls(again) == [72, 9])
    }

    /// Rows history lacks or can't name, which a call's line can come after.
    nonisolated static let rowsHistoryLacks: [TranscriptItem.Content] = [
        .notice(ThreadState.stopped),
        .notice("The reply may be incomplete."),
        .approvals([AnsweredApproval(command: "npm test", choice: .once)]),
        .result(title: "Backup finished", detail: "12 files"),
        .activity([ToolStep(id: "tool-3", name: "terminal", context: "ls", state: .done)]),
    ]

    @Test(arguments: rowsHistoryLacks)
    func aReloadKeepsTheLineAfterARowHistoryLacks(_ row: TranscriptItem.Content) throws {
        var live = answered
        let last = try #require(live.items.last).id
        live.insert(row, after: last)
        live.addVoiceCall(seconds: 72)
        var loaded = answered
        loaded.keepLiveDetails(from: live)
        #expect(calls(loaded) == [72])
        // After the reply it followed, and after the Stopped line put back there.
        let contents = loaded.items.map(\.content)
        #expect(contents.first == .user("What's on today?"))
        #expect(contents.last == .voiceCall(seconds: 72))
        if row == .notice(ThreadState.stopped) { #expect(contents.suffix(2).first == row) }
    }

    @Test func aReloadMidReplyKeepsTheLine() {
        var live = answered
        live.apply(event("message.start"))
        live.addVoiceCall(seconds: 30)
        var loaded = answered
        loaded.keepLiveDetails(from: live)
        #expect(calls(loaded) == [30])
    }

    @Test func theOfflineCacheKeepsIt() throws {
        var state = answered
        state.addVoiceCall(seconds: 72)
        let data = try JSONEncoder().encode(state.trimmed(to: CachedThread.itemLimit))
        let back = try JSONDecoder().decode(ThreadState.self, from: data)
        #expect(calls(back) == [72])
    }

    @Test func itIsNoMessage() throws {
        var state = answered
        state.addVoiceCall(seconds: 72)
        let line = try #require(state.items.last)
        // Not the chat list's preview, not found by Find, nothing to react to or quote, and not
        // a row Hermes stores.
        #expect(SidebarSummary(state, forABot: false).line?.text == "Two meetings.")
        #expect(ChatFind.plain(of: line) == nil)
        #expect(ChatFind.quotable(line) == nil)
        #expect(line.reactionRole == nil)
        #expect(!line.isUserRow)
        #expect(ReturnPoint(line) == nil)
    }
}
