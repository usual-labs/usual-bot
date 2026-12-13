import Foundation
import SwiftUI
import Testing

@testable import UsualUI

struct DetectedTextTests {
    private func kinds(_ text: String) -> [String] {
        DetectedItem.find(in: text).map { item in
            switch item.kind {
            case .date: "date: \(item.text)"
            case .address: "address: \(item.text)"
            case .phone: "phone: \(item.text)"
            case .path: "path: \(item.text)"
            }
        }
    }

    @Test func findsADateAnAddressANumberAndAPathInOrder() {
        let found = kinds(
            """
            Come by next Thursday at 10:00 AM at 1200 Harbor Road, Oakland, CA 94607. \
            Call (415) 555-0142 first. Notes are in /Users/Shared/Ops/notes.txt.
            """)
        let order = found.compactMap { $0.split(separator: ":").first.map(String.init) }
        #expect(order.filter { $0 != "date" } == ["address", "phone", "path"], "\(found)")
        #expect(order.first == "date")
        #expect(found.contains("phone: (415) 555-0142"))
        // The full stop after the path isn't part of it.
        #expect(found.last == "path: /Users/Shared/Ops/notes.txt")
    }

    @Test func leavesCodeLinksAndFileLinesAlone() {
        let text = """
            Run `cat /Users/Shared/a.txt` at 10:00 AM.

            ```
            ssh db-1 # Thursday at 3 PM, /home/hermes/notes.txt
            ```
            MEDIA:/home/hermes/report.txt
            See [the plan](https://example.com/2026/12/17) or https://example.com/call/4155550142.
            """
        let found = kinds(text)
        #expect(found.count == 1, "\(found)")
        #expect(found.first?.hasSuffix("10:00 AM") == true)
    }

    @Test func pathsNeedAFolderThatHoldsFiles() {
        #expect(kinds("Use /model or GET /api/v1/users, and/or ~/notes.md") == ["path: ~/notes.md"])
        #expect(kinds("Open file:///Users/me/a%20b.txt").first == "path: file:///Users/me/a%20b.txt")
        #expect(DetectedItem.expandedPath("file:///Users/me/a%20b.txt") == "/Users/me/a b.txt")
    }

    @Test func nowAndShortNumbersArentItems() {
        #expect(kinds("I'm on it now. It took 2026 tries and 555 steps.").isEmpty)
    }

    @Test func eachSpellingOnce() {
        let found = DetectedItem.find(in: "Call (415) 555-0142, or (415) 555-0142 after six.")
        #expect(found.filter { if case .phone = $0.kind { true } else { false } }.count == 1)
    }

    @Test func maskingKeepsEveryOffset() {
        let text = "Ünïçödé 👋🏽 `code` then\r\nline [link](https://x.y) done"
        let masked = DetectedItem.masking(text)
        #expect((masked as NSString).length == (text as NSString).length)
        #expect(!masked.contains("code") && !masked.contains("https"))
        #expect(masked.contains("done"))
    }

    @Test func marksEveryPlaceButCodeAndLinks() {
        let item = DetectedItem(text: "(415) 555-0142", kind: .phone("(415) 555-0142"))
        let blocks = MarkdownBlock.parse("Call (415) 555-0142 or `(415) 555-0142` or [(415) 555-0142](tel:4155550142).")
        guard case .paragraph(let text) = blocks.first else {
            Issue.record("Expected a paragraph")
            return
        }
        let marked = DetectedText.mark(text, with: [item])
        let runs = marked.runs.filter { $0[DetectedTextAttribute.self] != nil }
        #expect(runs.count == 1)
        #expect(runs.first.map { String(marked[$0.range].characters) } == "(415) 555-0142")
    }

    @Test func aTapFindsItsItem() throws {
        let items = [
            DetectedItem(text: "next Thursday", kind: .address),
            DetectedItem(text: "1200 Harbor Road", kind: .address),
        ]
        let url = try #require(DetectedText.url(for: 1))
        let web = try #require(URL(string: "https://example.com"))
        let past = try #require(DetectedText.url(for: 5))
        #expect(DetectedText.item(for: url, in: items) == items[1])
        #expect(DetectedText.item(for: web, in: items) == nil)
        #expect(DetectedText.item(for: past, in: items) == nil)
    }

    @Test func aDateWithoutATimeIsAWholeDay() throws {
        let noon = Date(timeIntervalSince1970: 1_800_000_000)
        let day = DetectedItem(
            text: "December 17", kind: .date(noon, duration: 0, timeZone: TimeZone(identifier: "UTC"), allDay: true),
            line: "The visit is on December 17")
        let event = try #require(DetectedEvent(day))
        #expect(event.allDay)
        #expect(event.end.timeIntervalSince(event.start) == 86_400)
        #expect(event.title == "The visit is on December 17")
        let file = event.calendarFile(now: noon)
        #expect(file.contains("DTSTART;VALUE=DATE:"))
        #expect(file.contains("SUMMARY:The visit is on December 17\r\n"))

        let timed = DetectedItem(text: "at 10:00", kind: .date(noon, duration: 0, timeZone: nil, allDay: false))
        let hour = try #require(DetectedEvent(timed))
        #expect(hour.end.timeIntervalSince(hour.start) == 3600)
        #expect(hour.calendarFile(now: noon).contains("DTSTART:20270115T080000Z"))
    }

    @Test func eventTitlesAreEscaped() throws {
        let item = DetectedItem(
            text: "at 10:00", kind: .date(Date(), duration: 0, timeZone: nil, allDay: false), line: "Lunch; then, docs")
        let file = try #require(DetectedEvent(item)).calendarFile(now: Date())
        #expect(file.contains(#"SUMMARY:Lunch\; then\, docs"#))
    }

    @Test func aShortItemDoesntTakeTheStartOfALongerOne() {
        let folder = DetectedItem(text: "/var/log/hermes", kind: .path("/var/log/hermes", onThisMac: false))
        let file = DetectedItem(
            text: "/var/log/hermes/gateway.log", kind: .path("/var/log/hermes/gateway.log", onThisMac: false))
        let text = AttributedString("Logs are in /var/log/hermes; the error is in /var/log/hermes/gateway.log.")
        let marked = DetectedText.mark(text, with: [folder, file])
        let found = marked.runs.compactMap { run in
            run[DetectedTextAttribute.self].map { "\(String(marked[run.range].characters)) → \($0.text)" }
        }
        #expect(
            found == [
                "/var/log/hermes → /var/log/hermes", "/var/log/hermes/gateway.log → /var/log/hermes/gateway.log",
            ])
    }

    @Test func copyPathKeepsThePathAsWritten() {
        #expect(DetectedItem.copiedPath("~/reports/q3.md") == "~/reports/q3.md")
        #expect(DetectedItem.copiedPath("file:///Users/me/a%20b.txt") == "/Users/me/a b.txt")
    }
}
