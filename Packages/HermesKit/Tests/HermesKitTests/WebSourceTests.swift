import Foundation
import Testing

@testable import HermesKit

struct WebSourceTests {
    private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    private func lastReply(_ state: ThreadState) -> Int {
        state.items.lastIndex { if case .assistant = $0.content { true } else { false } } ?? -1
    }

    @Test func aLiveSearchAndReadBecomeTheReplysSources() {
        var state = ThreadState()
        state.sendLocally("What's new?")
        state.apply(event("message.start", [:]))
        state.apply(event("tool.start", ["tool_id": "s", "name": "web_search", "args": ["query": "news"]]))
        state.apply(
            event(
                "tool.complete",
                [
                    "tool_id": "s", "name": "web_search",
                    "result": [
                        "success": true,
                        "data": [
                            "web": [
                                ["title": "One", "url": "https://one.example.com/a", "description": "First."],
                                ["title": "Two", "url": "https://www.two.example.com/b", "description": "Second."],
                                ["title": "Not a page", "url": "javascript:alert(1)"],
                            ]
                        ],
                    ],
                ]))
        state.apply(
            event(
                "tool.start",
                ["tool_id": "e", "name": "web_extract", "args": ["urls": ["https://one.example.com/a"]]]))
        state.apply(
            event(
                "tool.complete",
                [
                    "tool_id": "e", "name": "web_extract",
                    "result": [
                        "results": [
                            ["url": "https://one.example.com/a", "title": "One, read", "content": "The whole page."],
                            ["url": "https://gone.example.com", "title": "", "content": "", "error": "404"],
                        ]
                    ],
                ]))
        state.apply(event("message.complete", ["text": "Here's what I found."]))

        let sources = ThreadState.sources(in: state.items, replyAt: lastReply(state))
        #expect(sources.map(\.url) == ["https://one.example.com/a", "https://www.two.example.com/b"])
        #expect(sources.first?.title == "One, read")
        #expect(sources.first?.excerpt == "The whole page.")
        #expect(sources.last?.site == "two.example.com")
    }

    @Test func aReloadedChatKeepsOnlyTheAddressesItRead() {
        let history = [
            HistoryMessage(role: "user", text: "Read this"),
            HistoryMessage(role: "tool", name: "web_search", context: "q", toolCallId: "a", args: ["query": "q"]),
            HistoryMessage(
                role: "tool", name: "web_extract", toolCallId: "b", args: ["urls": ["https://docs.example.com/x"]]),
            HistoryMessage(role: "assistant", text: "Done."),
        ]
        let state = ThreadState(history: history, running: false)

        let sources = ThreadState.sources(in: state.items, replyAt: lastReply(state))
        #expect(sources == [WebSource(url: "https://docs.example.com/x", title: "")])
        #expect(sources.first?.shownTitle == "docs.example.com")
    }

    @Test func onlyTheLastReplyOfATurnShowsItsSources() {
        let history = [
            HistoryMessage(role: "user", text: "Look it up"),
            HistoryMessage(
                role: "tool", name: "web_extract", toolCallId: "b", args: ["urls": ["https://docs.example.com/x"]]),
            HistoryMessage(role: "assistant", text: "Reading."),
            HistoryMessage(role: "tool", name: "read_file", context: "notes.md"),
            HistoryMessage(role: "assistant", text: "Done."),
            HistoryMessage(role: "user", text: "Thanks"),
            HistoryMessage(role: "assistant", text: "Any time."),
        ]
        let state = ThreadState(history: history, running: false)
        let replies = state.items.indices.filter {
            if case .assistant = state.items[$0].content { true } else { false }
        }

        #expect(replies.map { ThreadState.sources(in: state.items, replyAt: $0).count } == [0, 1, 0])
    }

    @Test func aPageThatCouldntBeReadIsNoSource() {
        var state = ThreadState()
        state.sendLocally("Read it")
        state.apply(event("message.start", [:]))
        let args: JSONValue = ["urls": ["https://gone.example.com"]]
        state.apply(event("tool.start", ["tool_id": "e", "name": "web_extract", "args": args]))
        state.apply(
            event(
                "tool.complete",
                [
                    "tool_id": "e", "name": "web_extract", "args": args,
                    "result": ["results": [["url": "https://gone.example.com", "error": "404"]]],
                ]))
        let page: JSONValue = ["url": "https://x.example.com"]
        state.apply(event("tool.start", ["tool_id": "n", "name": "browser_navigate", "args": page]))
        state.apply(
            event("tool.complete", ["tool_id": "n", "name": "browser_navigate", "result": ["error": "timed out"]]))
        state.apply(event("message.complete", ["text": "It's gone."]))

        #expect(ThreadState.sources(in: state.items, replyAt: lastReply(state)).isEmpty)
    }

    @Test func aLongPageKeepsAPassageCutAtAWord() {
        let page = String(repeating: "word ", count: 1000)
        let kept = WebSource.kept(page)
        #expect(kept?.hasSuffix("…") == true)
        #expect((kept?.count ?? 0) <= WebSource.excerptLimit + 1)
    }
}
