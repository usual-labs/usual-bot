import Foundation
import SwiftUI
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct FindHighlightTests {
    @Test func theFinderHighlightsTheCurrentMessageStronglyAndTheRestSoftly() async {
        let finder = ChatFinder()
        finder.show("forge")
        let items = [
            TranscriptItem(id: 0, content: .user("deploy the site")),
            TranscriptItem(id: 1, content: .assistant("Done.")),
            TranscriptItem(id: 2, content: .assistant("Deploying now")),
        ]
        finder.items = { items }
        #expect(finder.highlight(of: 2) == nil)
        finder.open()
        finder.query = "deploy"
        finder.queryChanged()
        await finder.searched()
        #expect(finder.highlight(of: 2) == FindHighlight(query: "deploy", isCurrent: true))
        #expect(finder.highlight(of: 0) == FindHighlight(query: "deploy", isCurrent: false))
        #expect(finder.highlight(of: 1) == nil)
        finder.step(by: 1)
        finder.step(by: 1)
        #expect(finder.highlight(of: 0)?.isCurrent == true)
        #expect(finder.highlight(of: 2)?.isCurrent == false)
        // The words typed run ahead of the matches until they're found again: what's marked stays
        // what was found, never the new words in the old messages.
        finder.query = "site"
        #expect(finder.highlight(of: 2)?.query == "deploy")
        finder.queryChanged()
        // Until the search answers, the marks are still the last query's.
        #expect(finder.highlight(of: 2)?.query == "deploy")
        await finder.searched()
        #expect(finder.highlight(of: 2) == nil)
        #expect(finder.highlight(of: 0) == FindHighlight(query: "site", isCurrent: true))
        finder.close()
        #expect(finder.highlight(of: 0) == nil)
    }

    @Test func aWordSplitByFormattingIsMarkedWhole() throws {
        let text = try AttributedString(markdown: "Run the **stag**ing build")
        let marked = FindHighlight(query: "staging", isCurrent: false).marked(text)
        let tinted = marked.runs.filter { $0.backgroundColor == Theme.findMatch }
        #expect(tinted.map { String(marked[$0.range].characters) } == ["stag", "ing"])
        // The soft tint leaves the words their own colour.
        #expect(tinted.allSatisfy { $0.foregroundColor == nil })
    }

    @Test func aPhraseAcrossBoldAndPlainIsMarkedWhole() throws {
        let text = try AttributedString(markdown: "Then **ship the** beta build")
        let marked = FindHighlight(query: "the beta", isCurrent: false).marked(text)
        let tinted = marked.runs.filter { $0.backgroundColor == Theme.findMatch }
        #expect(tinted.map { String(marked[$0.range].characters) } == ["the", " beta"])
        // Its words apart are not the phrase: nothing is marked.
        #expect(FindHighlight(query: "beta ship", isCurrent: false).marked(text) == text)
    }

    @Test func theCurrentMatchTakesItsOwnInk() throws {
        let text = try AttributedString(markdown: "Staging is up; ask about *staging* later")
        let marked = FindHighlight(query: "staging", isCurrent: true).marked(text)
        let strong = marked.runs.filter { $0.backgroundColor == Theme.findCurrent }
        #expect(strong.map { String(marked[$0.range].characters) } == ["Staging", "staging"])
        #expect(strong.allSatisfy { $0.foregroundColor == Theme.findCurrentInk })
        #expect(FindHighlight(query: "nowhere", isCurrent: true).marked(text) == text)
    }

    #if os(macOS)
        @Test func aReplysTextViewMarksWordsInBoldCodeAndLinks() {
            let reply =
                "Run the **stag**ing build, then `staging`, and read [Staging notes](https://hermes.example.com)."
            let text = RichText.reply(MarkdownBlock.parse(reply), size: 15)
            let string = text.string as NSString
            let ranges = FindHighlight(query: "staging", isCurrent: true).ranges(in: text)
            #expect(ranges.map { string.substring(with: $0) } == ["staging", "staging", "Staging"])
        }

        @Test func yourMessageMarksThePhraseNotItsWords() {
            let text = RichText.mine("Book the café, then the CAFE near staging", size: 15)
            let string = text.string as NSString
            let ranges = FindHighlight(query: "the cafe", isCurrent: false).ranges(in: text.string)
            #expect(ranges.map { string.substring(with: $0) } == ["the café", "the CAFE"])
            #expect(FindHighlight(query: "cafe staging", isCurrent: false).ranges(in: text.string).isEmpty)
        }

        @Test func aReplysTextViewMarksAPhraseAcrossStylesAndALineBreakButNotAcrossBlocks() {
            let reply = "Ship **the** beta to\n[the staging](https://hermes.example.com) site.\n\nThe end of it"
            let text = RichText.reply(MarkdownBlock.parse(reply), size: 15)
            let string = text.string as NSString
            let marks = { (query: String) in
                FindHighlight(query: query, isCurrent: true).ranges(in: text).map { string.substring(with: $0) }
            }
            #expect(marks("ship the beta") == ["Ship the beta"])
            #expect(marks("to the staging").count == 1)
            #expect(marks("site the end").isEmpty)
        }

        @Test func aListsMarkersAreNotMarked() {
            let text = RichText.reply(MarkdownBlock.parse("1. first step\n2. second step"), size: 15)
            let string = text.string as NSString
            let marks = { (query: String) in
                FindHighlight(query: query, isCurrent: true).ranges(in: text).map { string.substring(with: $0) }
            }
            #expect(marks("1. first").isEmpty)
            #expect(marks("step 2.").isEmpty)
            #expect(marks("second step") == ["second step"])
        }

        @Test func theTextViewInksTheMatchShownAndLetsGoOfItAtOnce() throws {
            let view = SelectableTextView()
            view.show(.reply(MarkdownBlock.parse("Deploy to [staging](https://hermes.example.com) now"), size: 15))
            let layout = try #require(view.layoutManager)
            let at = (view.string as NSString).range(of: "staging").location
            func ink() -> NSColor? {
                layout.temporaryAttribute(.foregroundColor, atCharacterIndex: at, effectiveRange: nil) as? NSColor
            }
            // A link's colour is in the text, where the match's ink can take its place.
            #expect(
                view.textStorage?.attribute(.foregroundColor, at: at, effectiveRange: nil) as? NSColor == .linkColor)
            view.mark(FindHighlight(query: "staging", isCurrent: false))
            #expect(ink() == nil)
            view.mark(FindHighlight(query: "staging", isCurrent: true))
            #expect(ink() == RichText.findCurrentInk)
            // A message that changes under Find is marked again.
            view.show(.reply(MarkdownBlock.parse("Staging is up"), size: 15))
            #expect(layout.temporaryAttribute(.foregroundColor, atCharacterIndex: 0, effectiveRange: nil) != nil)
            view.mark(nil)
            #expect(layout.temporaryAttribute(.foregroundColor, atCharacterIndex: 0, effectiveRange: nil) == nil)
        }
    #endif
}
