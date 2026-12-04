import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct OutboxLineTests {
    private let calendar = Calendar(identifier: .gregorian)
    private let now = Date(timeIntervalSince1970: 1_792_735_200)

    private func message(_ text: String = "again") -> OutboxMessage {
        let outbox = Outbox()
        let thread = ChatThread.sample("scout", state: ThreadState())
        thread.outbox = outbox
        thread.detach()
        thread.send(text)
        return outbox["scout"][0]
    }

    @Test func aMessageWrittenTodayShowsItsTimeAndAnOlderOneItsDay() {
        let today = OutboxLine.written(now.addingTimeInterval(-600), now: now, calendar: calendar)
        let older = OutboxLine.written(now.addingTimeInterval(-3 * 86400), now: now, calendar: calendar)
        let time = now.addingTimeInterval(-600).formatted(date: .omitted, time: .shortened)
        let day = now.addingTimeInterval(-3 * 86400).formatted(date: .abbreviated, time: .shortened)
        #expect(today == "Written \(time)")
        #expect(older == "Written \(day)")
        #expect(today != older)
    }

    @Test func theHeadingSaysWhatTheyWaitForAndWhenOneIsTurnedDown() {
        let waiting = message()
        #expect(OutboxLine.heading(for: [waiting], canSend: false).hasPrefix("Waiting for a connection"))
        #expect(OutboxLine.heading(for: [waiting], canSend: true).hasPrefix("Sending"))
        var refused = waiting
        refused.status = .rejected("session is closed")
        #expect(OutboxLine.heading(for: [refused, waiting], canSend: true).hasPrefix("Not sent"))
    }

    @Test func aMessageSaysWhyItIsntSent() {
        var item = message()
        #expect(OutboxLine.status(of: item) == nil)
        item.status = .rejected("session is closed")
        #expect(OutboxLine.status(of: item) == "Not sent: session is closed")
        item.status = .unsure
        #expect(OutboxLine.status(of: item)?.contains("may have been sent") == true)
    }
}
