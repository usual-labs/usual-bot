import Foundation
import Testing

@testable import HermesKit

/// A reply's web searches and page reads show only as its tool steps: no Sources row, and nothing
/// of what they found kept for one.
struct WebStepTests {
    private func event(_ type: String, _ payload: JSONValue) -> GatewayEvent {
        GatewayEvent(type: type, sessionID: "s1", seq: nil, payload: payload)
    }

    @Test func aSearchAndReadAreStepsAndNothingMore() throws {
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
                            "web": [["title": "One", "url": "https://hermes.example.com/a", "description": "First."]]
                        ],
                    ],
                ]))
        state.apply(
            event(
                "tool.start",
                ["tool_id": "e", "name": "web_extract", "args": ["urls": ["https://hermes.example.com/a"]]]))
        state.apply(
            event(
                "tool.complete",
                [
                    "tool_id": "e", "name": "web_extract",
                    "result": [
                        "results": [["url": "https://hermes.example.com/a", "title": "One", "content": "The page."]]
                    ],
                ]))
        state.apply(event("message.complete", ["text": "Here's what I found."]))

        let steps = state.items.flatMap { item -> [ToolStep] in
            if case .activity(let steps) = item.content { steps } else { [] }
        }
        #expect(steps.map(\.name) == ["web_search", "web_extract"])
        #expect(steps.allSatisfy { $0.state == .done })
        #expect(state.items.last?.content == .assistant("Here's what I found."))

        // What the pages said isn't kept, so the offline cache doesn't carry it either.
        let saved = String(decoding: try JSONEncoder().encode(state), as: UTF8.self)
        #expect(!saved.contains("sources"))
        #expect(!saved.contains("First."))
        #expect(!saved.contains("The page."))
    }

    /// Written by the app before Sources were removed: a search step with its `sources`.
    private static let olderCache = #"""
        {"threads":{"atlas":{"state":{"items":[{"reactions":[],"content":{"user":{"_0":"What's new?"}},"id":0,"date":819630740.32853},{"reactions":[],"content":{"activity":{"_0":[{"name":"web_search","context":"","id":"s","state":{"done":{}},"sources":[{"title":"One","url":"https:\/\/hermes.example.com\/a","excerpt":"First."}]}]}},"id":1,"date":819630740.328882},{"reactions":[],"content":{"assistant":{"_0":"Here's what I found."}},"id":2,"date":819630740.329074}],"nextID":3,"turnStart":3,"isRunning":false,"draft":""},"unreadCount":0}},"contacts":[]}
        """#

    @Test func anOlderCacheWithSourcesStillLoads() throws {
        let snapshot = try JSONDecoder().decode(OfflineCache.Snapshot.self, from: Data(Self.olderCache.utf8))
        let items = try #require(snapshot.threads["atlas"]).state.items
        #expect(items.count == 3)
        guard case .activity(let steps) = items[1].content else {
            Issue.record("The search step didn't load")
            return
        }
        #expect(steps.map(\.name) == ["web_search"])
        #expect(items[2].content == .assistant("Here's what I found."))
        // The next save drops them.
        let saved = String(decoding: try JSONEncoder().encode(snapshot), as: UTF8.self)
        #expect(!saved.contains("sources"))
    }
}
