import Foundation
import Testing

@testable import HermesKit

struct CachedThreadTests {
    @Test func theOfflineCacheKeepsTheNewestHundredAndFiftyItems() {
        #expect(CachedThread.itemLimit == 150)
        let history = (0..<200).map { HistoryMessage(role: "assistant", text: "\($0)") }
        let state = ThreadState(history: history, running: false)
        let kept = state.trimmed(to: CachedThread.itemLimit)
        #expect(kept.items.count == 150)
        #expect(kept.items.first?.content == .assistant("50"))
        #expect(kept.items.last?.content == .assistant("199"))
    }
}
