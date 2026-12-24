import Foundation
import HermesKit
import Testing

@testable import UsualUI

/// How a link in a reply reads: its label and kind (`InlineLink`).
struct InlineLinkTests {
    private func label(_ address: String, written: String? = nil) -> String? {
        InlineLink.make(url: URL(string: address)!, written: written ?? address)?.label
    }

    @Test func pullRequestsAndIssuesReadAsTheirNumber() {
        for address in [
            "https://github.com/acme/web/pull/254", "https://github.com/acme/web/pull/254/files",
            "https://github.com/acme/web/pull/254#discussion_r1", "https://www.github.com/acme/web/pull/254",
            "https://github.com/acme/web/issues/254", "https://github.com/acme/web/issues/254#issuecomment-9",
        ] {
            #expect(label(address) == "#254", "\(address)")
        }
        let pull = InlineLink.make(url: URL(string: "https://github.com/acme/web/pull/254")!, written: "")
        #expect(pull?.kind == .pullRequest)
        #expect(pull?.tracked == .pullRequest(owner: "acme", repo: "web", number: 254))
        let issue = InlineLink.make(url: URL(string: "https://github.com/acme/web/issues/254")!, written: "")
        #expect(issue?.kind == .issue)
        // Hermes has no route that looks an issue up.
        #expect(issue?.tracked == nil)
    }

    @Test func aLinearIssueReadsAsItsIdentifier() {
        let address = "https://linear.app/usual-demo/issue/doc-42/rank-exact-titles-first"
        #expect(label(address) == "DOC-42")
        #expect(InlineLink.make(url: URL(string: address)!, written: address)?.kind == .linearIssue)
    }

    @Test func aPageReadsAsItsSiteAndAPathOfWords() {
        #expect(label("https://turbopuffer.com/docs/write") == "turbopuffer.com/docs/write")
        #expect(label("https://www.example.com/getting-started/v2/") == "example.com/g…ing-started/v2")
        #expect(label("https://www.example.com/docs/v2/") == "example.com/docs/v2")
        #expect(label("https://docs.example.com/write#limits") == "docs.example.com/write")
        // Ids, hashes, numbers, queries and file names say nothing: the site alone.
        #expect(label("https://notes.example.com/p/8f3a2c91") == "notes.example.com")
        #expect(label("https://search.example.com/docs?q=write") == "search.example.com")
        #expect(label("https://example.com/index.html") == "example.com")
        #expect(label("https://example.com/blog/2024/write") == "example.com")
        #expect(label("https://example.com") == "example.com")
        #expect(label("http://example.com/") == "example.com")
    }

    @Test func aLongLabelIsCutInItsMiddle() {
        // 27, 28 and 29 characters.
        #expect(label("https://abcdefghijk.com/abcdefghijk") == "abcdefghijk.com/abcdefghijk")
        #expect(label("https://abcdefghijk.com/abcdefghijkl") == "abcdefghijk.com/abcdefghijkl")
        #expect(label("https://abcdefghijk.com/abcdefghijklm") == "abcdefghijk.c…/abcdefghijklm")
        #expect(
            InlineLink.cut(String(repeating: "a", count: 13) + "-" + String(repeating: "b", count: 15))
                == String(repeating: "a", count: 13) + "…" + String(repeating: "b", count: 14))
        #expect(label("https://search-metrics.example.com/reports/weekly/latency") == "search-metric…weekly/latency")
    }

    @Test func aHostReadsLowercasedAndAnInternationalOneReadable() {
        #expect(label("https://Docs.Example.COM/Write") == "docs.example.com/Write")
        let idn = label("https://bücher.example/regal")
        #expect(idn == "bücher.example/regal", "\(idn ?? "nil")")
    }

    @Test func aLinksOwnWordsAreKept() {
        let url = "https://grafana.example.com/d/8f3a2c/search?from=now-7d"
        #expect(label(url, written: "the search dashboard") == "the search dashboard")
        #expect(label("https://github.com/acme/web/pull/12", written: "the fix") == "the fix")
        // The address without its scheme, or with `www.`, is still the address.
        #expect(label("https://github.com/acme/web/pull/12", written: "github.com/acme/web/pull/12") == "#12")
        #expect(label("http://www.example.com/docs", written: "www.example.com/docs") == "example.com/docs")
    }

    @Test func mailAppAndFileLinksKeepTheirWords() {
        for address in ["mailto:ivy@example.com", "usualbot://chat/forge", "file:///tmp/notes.md", "notes/plan.md"] {
            #expect(InlineLink.make(url: URL(string: address)!, written: address) == nil, "\(address)")
        }
    }

    @Test func anAddressWithAPortOrUserIsNeverTracked() {
        for address in ["https://github.com:443/acme/web/pull/12", "https://me@github.com/acme/web/pull/12"] {
            let link = InlineLink.make(url: URL(string: address)!, written: address)
            #expect(link?.tracked == nil, "\(address)")
            #expect(link?.kind == .page, "\(address)")
        }
    }

    @Test func punctuationAfterAnAddressStaysOutsideTheLink() {
        for (text, address) in [
            ("see https://x.example.com/a.", "https://x.example.com/a"),
            ("see https://x.example.com/a, then", "https://x.example.com/a"),
            ("(see https://x.example.com/a)", "https://x.example.com/a"),
            ("open usualbot://chat/forge.", "usualbot://chat/forge"),
            ("open usualbot://chat/forge, then", "usualbot://chat/forge"),
        ] {
            let linked = Links.detect(in: text)
            let links = linked.runs.compactMap { run in run.link.map { _ in String(linked[run.range].characters) } }
            #expect(links == [address], "\(text)")
        }
    }

    /// A link whose label hides where it goes gets a card; an address shown whole doesn't.
    @Test func aCardOnlyWhereTheLabelHidesTheAddress() throws {
        func hides(_ address: String, written: String? = nil) throws -> Bool {
            let url = try #require(URL(string: address))
            return try #require(InlineLink.make(url: url, written: written ?? address)).hidesAddress(of: url)
        }
        #expect(try !hides("https://docs.example.com/write"))
        #expect(try !hides("https://www.docs.example.com/write/"))
        #expect(try hides("https://search-metrics.example.com/reports/weekly/latency"))
        #expect(try hides("https://grafana.example.com/d/8f3a2c/search"))
        #expect(try hides("https://docs.example.com/write?tab=2"))
        #expect(try hides("https://docs.example.com/write", written: "the guide"))
        #expect(try hides("https://github.com/acme/web/pull/12"))
        #expect(try hides("https://github.com/acme/web/issues/3"))
    }

    @Test func aLabelBreaksOnlyBetweenItsParts() {
        #expect(InlineLink.breakable("docs.example.com/write") == "docs.\u{200B}example.\u{200B}com/\u{200B}write")
        #expect(InlineLink.breakable("a-b/") == "a-\u{200B}b/")
    }
}
