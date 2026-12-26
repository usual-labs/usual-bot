import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor struct PicturePileTests {
    private func media(_ name: String) -> MarkdownBlock { .media(path: "/home/h/\(name)") }

    @Test func twoPicturesTogetherPile() {
        let blocks = MarkdownBlock.parse("MEDIA:/a.png\nMEDIA:/b.png")
        let parts = PictureRun.parts(blocks)
        #expect(parts.count == 1)
        guard case .pile(let piled) = parts[0] else {
            Issue.record("two pictures together didn't pile: \(parts)")
            return
        }
        #expect(piled.count == 2)
    }

    @Test func textBetweenPicturesSplitsTheRuns() {
        let blocks = MarkdownBlock.parse("MEDIA:/a.png\nMEDIA:/b.png\n\nThen this.\n\nMEDIA:/c.png\nMEDIA:/d.png")
        let parts = PictureRun.parts(blocks)
        let piles = parts.compactMap { piece -> Int? in
            if case .pile(let piled) = piece { piled.count } else { nil }
        }
        #expect(piles == [2, 2])
        #expect(parts.contains { if case .block(.paragraph) = $0 { true } else { false } })
    }

    @Test func aSinglePictureStaysABlock() {
        let parts = PictureRun.parts(MarkdownBlock.parse("MEDIA:/a.png"))
        #expect(parts.count == 1)
        guard case .block(.media) = parts[0] else {
            Issue.record("a single picture piled")
            return
        }
    }

    @Test func aRunOfSevenIsOnePileWithCountSevenAndThreeCards() {
        let text = (1...7).map { "MEDIA:/p\($0).png" }.joined(separator: "\n")
        let parts = PictureRun.parts(MarkdownBlock.parse(text))
        #expect(parts.count == 1)
        guard case .pile(let piled) = parts[0] else {
            Issue.record("seven pictures didn't pile")
            return
        }
        #expect(piled.count == 7)
        #expect(PicturePile.cardsDrawn(count: piled.count) == 3)
    }

    @Test func aPileAppearsAtTwoPicturesAndKeepsItsPlaceAtThree() throws {
        let one = PictureRun.parts(MarkdownBlock.parse("Here.\nMEDIA:/a.png"))
        #expect(!one.contains { if case .pile = $0 { true } else { false } })
        let two = PictureRun.parts(MarkdownBlock.parse("Here.\nMEDIA:/a.png\nMEDIA:/b.png"))
        let three = PictureRun.parts(MarkdownBlock.parse("Here.\nMEDIA:/a.png\nMEDIA:/b.png\nMEDIA:/c.png"))
        let twoIndex = try #require(two.firstIndex { if case .pile = $0 { true } else { false } })
        let threeIndex = try #require(three.firstIndex { if case .pile = $0 { true } else { false } })
        #expect(twoIndex == threeIndex)
        guard case .pile(let atTwo) = two[twoIndex], case .pile(let atThree) = three[threeIndex] else { return }
        #expect(PictureRun.identity(atTwo) == PictureRun.identity(atThree))
        #expect(atThree.count == 3)
    }

    @Test func aPictureOnlyReplyHasNoBubbleAndAReplyWithTextKeepsIts() {
        let pictures = MarkdownBlock.parse("MEDIA:/a.png\nMEDIA:/b.png\nMEDIA:/c.png")
        #expect(!ReplyLook.drawsBubble(for: pictures, onGlass: false, matchesBubbles: false))
        let withText = MarkdownBlock.parse("Here they are.\nMEDIA:/a.png\nMEDIA:/b.png")
        #expect(ReplyLook.drawsBubble(for: withText, onGlass: false, matchesBubbles: false))
        let one = MarkdownBlock.parse("MEDIA:/a.png")
        #expect(ReplyLook.drawsBubble(for: one, onGlass: false, matchesBubbles: false))
    }

    @Test func openingAPileShowsOnlyItsPicturesInOrder() {
        let library = [
            picture("/old.png", itemID: 1),
            picture("/a.png", itemID: 2),
            picture("/b.png", itemID: 3),
            picture("/c.png", itemID: 4),
            picture("/later.png", itemID: 5),
        ]
        let requests = [
            PictureRequest(source: .gateway("/a.png"), name: "a.png", profile: "forge"),
            PictureRequest(source: .gateway("/b.png"), name: "b.png", profile: "forge"),
            PictureRequest(source: .gateway("/c.png"), name: "c.png", profile: "forge"),
        ]
        let shown = PicturePile.showing(requests, in: library, start: 0)
        #expect(shown.pictures.map(\.name) == ["a.png", "b.png", "c.png"])
        #expect(shown.start == 0)
        #expect(Set(shown.pictures.map(\.id)).count == 3)
        #expect(shown.pictures[0].author == .agent)
        #expect(shown.peeks)
    }

    @Test func aPictureTheLibraryLacksGetsAUniqueID() {
        let requests = [
            PictureRequest(source: .gateway("/x.png"), name: "x.png", profile: "forge"),
            PictureRequest(source: .gateway("/y.png"), name: "y.png", profile: "forge"),
        ]
        let shown = PicturePile.showing(requests, in: [], start: 0)
        #expect(shown.pictures.map(\.id) == ["opened-0", "opened-1"])
    }

    @Test func thePileIsLabelledWithItsCount() {
        #expect(PicturePile.label(count: 3) == "3 pictures")
        #expect(PicturePile.hint == "Opens the first")
    }

    private func picture(_ path: String, itemID: Int) -> ChatPicture {
        ChatPicture(
            LibraryItem(
                contactID: "forge", itemID: itemID, author: .agent, date: nil, kind: .image,
                title: (path as NSString).lastPathComponent, source: .gateway(path), profile: "forge",
                position: 0))
    }
}
