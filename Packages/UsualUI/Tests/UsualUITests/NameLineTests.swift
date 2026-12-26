import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct NameLineTests {
    private let since = Date(timeIntervalSince1970: 1_000_000)

    @Test func nothingAppliesSaysNothing() {
        #expect(NameLine.choose(link: nil, paused: false, workingSince: nil, advanced: false) == nil)
    }

    /// The link note, then Paused, then Working.
    @Test func theLinkNoteComesFirstThenPausedThenWorking() {
        #expect(
            NameLine.choose(link: .noNetwork, paused: true, workingSince: since, advanced: false)
                == .link(.noNetwork))
        #expect(NameLine.choose(link: nil, paused: true, workingSince: since, advanced: false) == .paused)
        #expect(
            NameLine.choose(link: nil, paused: false, workingSince: since, advanced: false)
                == .working(since: since))
    }

    /// The Advanced view keeps its bar, so the name says nothing about the work.
    @Test func theAdvancedViewSaysNothingAboutTheWork() {
        #expect(NameLine.choose(link: nil, paused: false, workingSince: since, advanced: true) == nil)
        #expect(NameLine.choose(link: nil, paused: true, workingSince: since, advanced: true) == .paused)
    }

    @Test func theMacSaysForHowLong() {
        #expect(NameLine.workingText(seconds: 4 * 60 + 10, onPhone: false) == "Working · 4 min")
        #expect(NameLine.workingText(seconds: 30, onPhone: false) == "Working")
        #expect(NameLine.workingText(seconds: 4 * 60, onPhone: false, withTime: false) == "Working")
    }

    @Test func theIPhoneSaysOnlyWorking() {
        #expect(NameLine.workingText(seconds: 4 * 60, onPhone: true) == "Working")
    }

    @Test func voiceOverHearsItInWords() {
        #expect(NameLine.workingSpoken(seconds: 4 * 60) == "Working in the background, 4 minutes")
        #expect(NameLine.workingSpoken(seconds: 10) == "Working in the background")
    }

    /// The Simple view has no bar for background commands; the Advanced view keeps it.
    @Test func theSimpleViewAddsNoProcessesBar() {
        #expect(!ComposerBar.showsProcesses(running: true, advanced: false))
        #expect(ComposerBar.showsProcesses(running: true, advanced: true))
        #expect(!ComposerBar.showsProcesses(running: false, advanced: true))
    }
}

/// Mac chat: a running reply's line under the name.
struct ReplyNameLineTests {
    private let since = Date(timeIntervalSince1970: 1_000_000)

    private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    /// Offline or reconnecting the link says so; then Paused; then the reply; then background work.
    @Test func theLinkThenPausedThenTheReplyThenBackgroundWork() {
        let reply = WorkingRow.Words(text: "Reading", since: since)
        #expect(
            NameLine.choose(link: .noNetwork, paused: false, reply: reply, workingSince: since, advanced: false)
                == .link(.noNetwork))
        #expect(NameLine.choose(link: nil, paused: true, reply: reply, workingSince: since, advanced: false) == .paused)
        #expect(
            NameLine.choose(link: nil, paused: false, reply: reply, workingSince: since, advanced: false)
                == .reply("Reading", since: since))
        #expect(
            NameLine.choose(link: nil, paused: false, reply: reply, workingSince: nil, advanced: true)
                == .reply("Reading", since: since))
    }

    /// The plain verb without "…", never the Bot's reasoning nor a tool's name.
    @Test func theVerbIsPlainAndNeverTheReasoning() {
        var state = ThreadState()
        state.sendLocally("Hi")
        state.apply(event("reasoning.delta", ["text": "I'm splitting the work into two parts."]))
        #expect(WorkingRow.plainWords(for: state).text == "Thinking")
        state.apply(event("tool.start", ["tool_id": "1", "name": "terminal", "context": "ls"]))
        state.apply(event("reasoning.delta", ["text": "Now the logs."]))
        #expect(WorkingRow.plainWords(for: state).text == "Running a command")
        state.apply(event("tool.complete", ["tool_id": "1"]))
        state.apply(event("tool.start", ["tool_id": "2", "name": "cronjob_secret", "context": ""]))
        #expect(WorkingRow.plainWords(for: state).text == "Using a tool")
        state.apply(event("status.update", ["kind": "compacting"]))
        #expect(WorkingRow.plainWords(for: state).text == "Summarising the chat")
        state.apply(event("message.delta", ["text": "Hel"]))
        #expect(WorkingRow.plainWords(for: state).text == "Typing")
    }

    /// Hermes's wait line names the provider and the error after its fixed start: the header says
    /// only that the Bot waits.
    @Test func aProvidersWaitIsJustWaiting() {
        var state = ThreadState()
        state.sendLocally("Hi")
        state.apply(event("thinking.delta", ["text": "⏳ Waiting on provider response (Acme overloaded: try later)"]))
        #expect(state.live.status != nil)
        #expect(WorkingRow.plainWords(for: state).text == "Waiting")
        #expect(WorkingRow.plainWords(for: state, needsYou: true).text == "Waiting on you")
    }

    /// Every outcome, both ways the tools can read: at most three words, no "…".
    @Test func eachStateIsAFewPlainWords() {
        let tools: [ReplyState.Tool] = [.read, .edit, .run, .search, .web, .phone, .other]
        let all: [ReplyState] = [.typing, .thinking, .waiting, .summarising, .needsYou] + tools.map { .tool($0) }
        for state in all {
            let words = state.words
            #expect(words.split(separator: " ").count <= 3 && !words.contains("…"), "\(words)")
        }
    }
}
