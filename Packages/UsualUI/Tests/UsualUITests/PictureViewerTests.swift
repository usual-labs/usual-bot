import CoreGraphics
import Foundation
import Testing

@testable import HermesKit
@testable import UsualUI

struct PictureViewerTests {
    private func item(
        _ path: String, itemID: Int, author: MessageHit.Author = .agent, profile: String? = "forge",
        roomFile: RoomFile? = nil
    ) -> ChatPicture {
        ChatPicture(
            HermesKit.LibraryItem(
                contactID: "forge", itemID: itemID, author: author, date: nil, kind: .image,
                title: (path as NSString).lastPathComponent, source: .gateway(path), profile: profile,
                roomFile: roomFile, position: 0))
    }

    @Test func twoOpenedPicturesHaveDifferentIDs() {
        let first = ChatPicture(PictureRequest(source: .gateway("/a.png"), name: "a.png", profile: "forge"))
        let second = ChatPicture(PictureRequest(source: .gateway("/b.png"), name: "b.png", profile: "forge"))
        #expect(first.id != second.id)
    }

    @Test func opensAtTheNewestCopyOfTheSameFile() {
        let pictures = [item("/a.png", itemID: 1), item("/b.png", itemID: 2), item("/a.png", itemID: 3)]
        let request = PictureRequest(source: .gateway("/a.png"), name: "a.png", profile: "forge")
        #expect(request.index(in: pictures) == 2)
        // Another Bot's file at the same path isn't this one.
        #expect(PictureRequest(source: .gateway("/a.png"), name: "a.png", profile: "atlas").index(in: pictures) == nil)
        #expect(PictureRequest(source: .gateway("/c.png"), name: "c.png", profile: "forge").index(in: pictures) == nil)
    }

    @Test func aRoomFileIsFoundByItsID() {
        let file = RoomFile(
            attachmentID: "att_1", eventID: "e1", kind: .image, name: "hero.png", size: 10, mime: "image/png")
        let pictures = [item("hero.png", itemID: 1), item("hero.png", itemID: 2, profile: nil, roomFile: file)]
        let request = PictureRequest(source: .gateway("hero.png"), name: "hero.png", profile: nil, roomFileID: "att_1")
        #expect(request.index(in: pictures) == 1)
    }

    @Test func voiceOverSaysWhichPictureAndWhoSentIt() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let picture = ChatPicture(
            HermesKit.LibraryItem(
                contactID: "forge", itemID: 1, author: .agent, date: now.addingTimeInterval(-86_400), kind: .image,
                title: "shot.png", source: .gateway("/shot.png"), profile: "forge", position: 0))
        #expect(
            ChatPicture.spoken(picture, at: 2, of: 12, chatName: "Forge", now: now)
                == "Picture 3 of 12, from Forge, Yesterday")
        #expect(item("/b.png", itemID: 1, author: .you).from(chatName: "Forge") == "from you")
    }

    @Test func zoomStaysInRangeAndCentresAtFullSize() {
        var zoom = PictureZoom()
        zoom.zoomOut()
        #expect(zoom.scale == 1)
        zoom.toggle()
        #expect(zoom.isZoomed)
        zoom.move(by: CGSize(width: 10_000, height: 0), in: CGSize(width: 100, height: 100))
        #expect(zoom.offset.width == 100 * (PictureZoom.doubleTap - 1) / 2)
        for _ in 0..<20 { zoom.zoomIn() }
        #expect(zoom.scale == PictureZoom.range.upperBound)
        zoom.set(0.5)
        #expect(zoom == PictureZoom())
    }

    @Test func undoTakesBackTheLastMarkAndNotesFollowThePins() {
        var markup = Markup()
        markup.draw([CGPoint(x: 0.1, y: 0.1), CGPoint(x: 2, y: -1)])
        let first = markup.pin(at: CGPoint(x: 0.5, y: 0.5))
        markup.pin(at: CGPoint(x: 0.7, y: 0.7))
        markup.setNote("cut off", for: first)
        #expect(markup.strokes.first?.last == CGPoint(x: 1, y: 0))
        #expect(markup.notes == ["cut off", ""])
        markup.undo()
        #expect(markup.notes == ["cut off"])
        markup.undo()
        markup.undo()
        #expect(markup.isEmpty && !markup.canUndo)
        markup.draw([CGPoint(x: 0.2, y: 0.2)])
        markup.clear()
        #expect(markup == Markup())
    }
}
