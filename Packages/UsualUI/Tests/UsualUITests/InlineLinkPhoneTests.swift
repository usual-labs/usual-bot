import Foundation
import HermesKit
import SwiftUI
import Testing

@testable import UsualUI

/// What the iPhone draws for a reply's links, and which link a touch hits.
@MainActor
struct InlineLinkPhoneTests {
    private let pull = "https://github.com/usual-demo/docs-site/pull/128"
    private let open = "https://github.com/usual-demo/docs-site/pull/131"
    private let issue = "https://github.com/usual-demo/docs-site/issues/254"
    private let page = "https://docs.example.com/write"
    private let longPage = "https://search-metrics.example.com/reports/weekly/latency"
    private let dashboard = "https://grafana.example.com/d/8f3a2c/search?from=now-7d"

    @Test func chipsAreNotOfferedOnAnyPlatform() {
        let found = LinkPreviewRow.found(
            in: "See https://x.com/someone/status/1868000000000000001 and \(pull) today")
        let post = URL(string: "https://x.com/someone/status/1868000000000000001")!
        #expect(found.parts(showingPosts: true) == [.post(post, id: "1868000000000000001")])
        #expect(
            found.parts(showingPosts: true).allSatisfy { part in
                if case .chips = part { return false }
                return true
            })
        #expect(found.parts(showingPosts: false).isEmpty)
    }

    @Test func thePhoneDrawsTheSameCharactersAsTheMac() {
        let merged = TrackedLinkStatus(state: .merged, name: "Merged", title: "Build the docs index every night")
        for (address, written) in [
            (pull, pull), (open, open), (issue, issue), (page, page), (longPage, longPage),
            (dashboard, "the search dashboard"),
        ] {
            let url = URL(string: address)!
            let status: TrackedLinkStatus? = address == pull ? merged : nil
            let drawn = InlineLinkDisplay.drawn(
                url: url, written: written, inCell: false, status: status, mine: false)
            #expect(drawn.stored.hasPrefix("\u{FFFC}\u{2060}"), "\(address)")
            if drawn.shortened {
                #expect(drawn.stored.contains("\u{2066}") && drawn.stored.hasSuffix("\u{2069}"), "\(address)")
            }
            let made = InlineLink.make(url: url, written: written)
            #expect(drawn.link == made)
            #expect(drawn.symbol == made.map { InlineLinkDisplay.symbol(for: $0, status: status) })
            if let made, made.kind == .page {
                #expect(InlineLinkDisplay.symbol(for: made, status: nil) == "globe")
            }
        }
        let pr = InlineLinkDisplay.drawn(
            url: URL(string: pull)!, written: pull, inCell: false, status: merged, mine: false)
        #expect(pr.stored == "\u{FFFC}\u{2060}\u{2066}#128\u{2069}")
        #expect(pr.symbol == "arrow.triangle.merge")
        let openDrawn = InlineLink.make(url: URL(string: open)!, written: open)!
        #expect(
            String(
                describing: InlineLinkDisplay.color(
                    for: openDrawn, status: TrackedLinkStatus(state: .open, name: "Open", title: "x"), mine: false,
                    ink: Theme.ink))
                == String(describing: Theme.openLink))
        #expect(
            String(
                describing: InlineLinkDisplay.color(
                    for: openDrawn, status: merged, mine: true, ink: Theme.userBubbleInk))
                == String(describing: Theme.userBubbleInk))
        let words = InlineLinkDisplay.drawn(
            url: URL(string: dashboard)!, written: "the search dashboard", inCell: false, status: nil, mine: false)
        #expect(words.stored == "\u{FFFC}\u{2060}the search dashboard")
        #expect(!words.shortened)
    }

    @Test func aTouchHitsTheLinkInItsBand() {
        let line = InlineLinkHit.Line(
            id: "a", rect: CGRect(x: 10, y: 0, width: 80, height: 22.8), midY: 11.4, height: 22.8)
        #expect(InlineLinkHit.link(at: CGPoint(x: 14, y: 11.4), lines: [line]) == "a")
        #expect(InlineLinkHit.link(at: CGPoint(x: 50, y: 11.4), lines: [line]) == "a")
        // The rect is already padded 2.27 pt each side, so 2 pt beside the glyphs is inside it.
        #expect(InlineLinkHit.link(at: CGPoint(x: 11, y: 11.4), lines: [line]) == "a")
        #expect(InlineLinkHit.link(at: CGPoint(x: 50, y: 11.4 - 20), lines: [line]) == "a")
        #expect(InlineLinkHit.link(at: CGPoint(x: 50, y: 11.4 - 23), lines: [line]) == nil)
        #expect(InlineLinkHit.link(at: CGPoint(x: 200, y: 11.4), lines: [line]) == nil)

        let next = InlineLinkHit.Line(
            id: "b", rect: CGRect(x: 10, y: 22.8, width: 80, height: 22.8), midY: 34.2, height: 22.8)
        #expect(InlineLinkHit.link(at: CGPoint(x: 50, y: 20), lines: [line, next]) == "a")
        #expect(InlineLinkHit.link(at: CGPoint(x: 50, y: 26), lines: [line, next]) == "b")

        let left = InlineLinkHit.Line(
            id: "l", rect: CGRect(x: 0, y: 0, width: 40, height: 22.8), midY: 11.4, height: 22.8)
        let right = InlineLinkHit.Line(
            id: "r", rect: CGRect(x: 60, y: 0, width: 40, height: 22.8), midY: 11.4, height: 22.8)
        #expect(InlineLinkHit.link(at: CGPoint(x: 20, y: 11.4), lines: [left, right]) == "l")
        #expect(InlineLinkHit.link(at: CGPoint(x: 80, y: 11.4), lines: [left, right]) == "r")
        #expect(InlineLinkHit.link(at: CGPoint(x: 49, y: 11.4), lines: [left, right]) == "l")
        #expect(InlineLinkHit.link(at: CGPoint(x: 51, y: 11.4), lines: [left, right]) == "r")

        let wrap1 = InlineLinkHit.Line(
            id: "w", rect: CGRect(x: 10, y: 0, width: 100, height: 22.8), midY: 11.4, height: 22.8)
        let wrap2 = InlineLinkHit.Line(
            id: "w", rect: CGRect(x: 10, y: 22.8, width: 40, height: 22.8), midY: 34.2, height: 22.8)
        #expect(InlineLinkHit.link(at: CGPoint(x: 20, y: 34.2), lines: [wrap1, wrap2]) == "w")
        #expect(InlineLinkHit.link(at: CGPoint(x: 20, y: 80), lines: [wrap1, wrap2]) == nil)
    }

    @Test func aTapOpensOnceAndAHoldOnALinkLeavesTheMessage() {
        var opener = InlineLinkOpen()
        opener.touchDown()
        let first = opener.open()
        let second = opener.open()
        #expect(first)
        #expect(!second)
        // A line whose baseline is 18 pt down a 22.8 pt box, as `Text.Layout` places it.
        let box = CGRect(x: 10, y: 0, width: 80, height: 22.8)
        let mid = InlineLinkHit.bandCenter(originY: 18, typographic: box)
        let link = InlineLinkHit.Line(id: "a", rect: box, midY: mid, height: 22.8)
        #expect(!InlineLinkHit.messageHoldBegins(at: CGPoint(x: 40, y: mid), lines: [link]))
        #expect(InlineLinkHit.messageHoldBegins(at: CGPoint(x: 40, y: mid + 30), lines: [link]))
    }

    @Test func aTouchOnTheLineBelowALinkMissesAndTheLinksTopHits() {
        let box = CGRect(x: 10, y: 0, width: 80, height: 22.8)
        let mid = InlineLinkHit.bandCenter(originY: 18, typographic: box)
        let link = InlineLinkHit.Line(id: "a", rect: box, midY: mid, height: 22.8)
        // The words of the next line sit about one line pitch below this line's middle.
        #expect(InlineLinkHit.link(at: CGPoint(x: 40, y: box.midY + 22.8), lines: [link]) == nil)
        // 2 pt inside the link's top edge.
        #expect(InlineLinkHit.link(at: CGPoint(x: 40, y: box.minY + 2), lines: [link]) == "a")
    }

    @Test func spokenWordsDropTheMarks() {
        let merged = TrackedLinkStatus(state: .merged, name: "Merged", title: "Build the docs index every night")
        let pr = InlineLinkDisplay.drawn(
            url: URL(string: pull)!, written: pull, inCell: false, status: merged, mine: false)
        #expect(pr.spoken == "Pull request 128, Merged: Build the docs index every night")
        let pageDrawn = InlineLinkDisplay.drawn(
            url: URL(string: page)!, written: page, inCell: false, status: nil, mine: false)
        #expect(pageDrawn.spoken == "docs.example.com/write")
        let words = InlineLinkDisplay.drawn(
            url: URL(string: dashboard)!, written: "the search dashboard", inCell: false, status: nil, mine: false)
        #expect(words.spoken == "the search dashboard")

        var text = Links.detect(in: "See \(page) today.")
        text = InlineLinkDisplay.shown(text, size: 17, ink: Theme.ink, mine: false, inCell: false, states: [:])
        let reading = InlineLinkDisplay.reading(text)
        #expect(!reading.contains("\u{FFFC}") && !reading.contains("\u{2060}"))
        #expect(!reading.contains("\u{2066}") && !reading.contains("\u{2069}"))
        #expect(reading.contains("docs.example.com/write"))
    }

    @Test func findMarksAShortenedAddressWhole() {
        var text = Links.detect(in: "I merged \(pull) into main. See \(page) today.")
        text = InlineLinkDisplay.shown(text, size: 17, ink: Theme.ink, mine: false, inCell: false, states: [:])
        let marked = FindHighlight(query: "docs-site", isCurrent: true).marked(text)
        let linkRuns = marked.runs.filter { $0[WrittenLinkAttribute.self]?.written == pull }
        #expect(!linkRuns.isEmpty)
        #expect(linkRuns.allSatisfy { $0.backgroundColor != nil })
        #expect(String(marked.characters).contains("\u{FFFC}"))
        let pageRuns = marked.runs.filter { $0[WrittenLinkAttribute.self]?.written == page }
        #expect(pageRuns.allSatisfy { $0.backgroundColor == nil })
        let blocks = FindText.reply(MarkdownBlock.parse("I merged \(pull) into main. See \(page) today."))
        let query = FindHighlight(query: "docs-site", isCurrent: true)
        let written = "I merged \(pull) into main. See \(page) today."
        #expect(FindText.reply(MarkdownBlock.parse(written)).flatMap { query.ranges(in: $0) }.count == 1)
        #expect(blocks.flatMap { query.ranges(in: $0) }.count == 1)
        #expect(SelectableText.plain("See \(pull)").contains(pull))
        var dash = Links.detect(in: AttributedString("See [the search dashboard](\(dashboard))."))
        dash = InlineLinkDisplay.shown(dash, size: 17, ink: Theme.ink, mine: false, inCell: false, states: [:])
        let words = FindHighlight(query: "dashboard", isCurrent: true).marked(dash)
        #expect(String(words.characters).contains("dashboard"))
    }

    @Test func everyIconReservesTheSameSlot() {
        let metrics = InlineLinkDisplay.Metrics(size: 17)
        let slot = InlineLinkDisplay.reservedSlot(size: 17)
        let icons = ["globe", "smallcircle.filled.circle", "arrow.triangle.merge"]
        let own = icons.map { symbol in
            metrics.bearing
                + InlineLinkDisplay.inkWidth(of: symbol, size: 17, pull: symbol.hasPrefix("arrow"))
                + metrics.gap
        }
        // A globe and a merge arrow do not share an ink width, so a slot cut to each icon
        // would start the three labels at three distances.
        #expect(Set(own).count > 1)
        #expect(icons.map { _ in metrics.slot } == [slot, slot, slot])
        #expect(slot == metrics.bearing + InlineLinkDisplay.widestInk(size: 17) + metrics.gap)
        #expect(own.allSatisfy { $0 <= slot })
    }

    @Test func voiceOverOffersTheReplyThenEachLink() {
        let bounds = CGRect(x: 0, y: 0, width: 300, height: 46)
        let first = InlineLinkHit.Line(
            id: "page", rect: CGRect(x: 10, y: 0, width: 80, height: 22.8), midY: 11.4, height: 22.8)
        let second = InlineLinkHit.Line(
            id: "pull", rect: CGRect(x: 10, y: 22.8, width: 60, height: 22.8), midY: 34.2, height: 22.8)
        let items = InlineLinkSpeech.items(
            reading: "See docs.example.com/write and #128.", bounds: bounds, lines: [second, first],
            names: ["page": "docs.example.com/write", "pull": "Pull request 128"])
        #expect(items.count == 3)
        #expect(items[0].name == "See docs.example.com/write and #128.")
        #expect(!items[0].isLink)
        #expect(items[1].name == "docs.example.com/write" && items[1].isLink)
        #expect(items[2].name == "Pull request 128" && items[2].isLink)
        #expect(items[1].trait == .link && items[2].trait == .link)
        #expect(items[0].trait == nil)
        #expect(bounds.contains(items[1].frame) && bounds.contains(items[2].frame))
        #expect(items[1].frame.width > 0 && items[1].frame.height > 0)
        // A padded rectangle that starts left of the text is cut back to the text.
        let padded = InlineLinkHit.Line(
            id: "edge", rect: CGRect(x: -2.27, y: 0, width: 40, height: 22.8), midY: 11.4, height: 22.8)
        let edge = InlineLinkSpeech.items(
            reading: "See the issue.", bounds: bounds, lines: [padded], names: ["edge": "#254"])
        #expect(edge.count == 2 && edge[1].isLink && edge[1].name == "#254")
        #expect(bounds.contains(edge[1].frame))
    }
}
