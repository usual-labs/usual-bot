import CoreGraphics
import SwiftUI
import Testing

@testable import UsualUI

#if os(macOS)
    import AppKit
#endif

/// Where the Mac viewer's picture sits, what a click beside it does, its menu and zoom buttons.
struct PictureStageTests {
    /// The Mac viewer's margins: the bar above, the arrows beside.
    private let margin = EdgeInsets(top: 64, leading: 72, bottom: 32, trailing: 72)
    private let space = CGSize(width: 1000, height: 800)

    @Test func aPortraitPictureFillsTheHeightBetweenTheMargins() {
        let rect = PictureLayout.fitted(CGSize(width: 390, height: 844), in: space, margin: margin)
        #expect(abs(rect.minY - 64) < 0.01 && abs(rect.maxY - 768) < 0.01)
        #expect(abs(rect.midX - 500) < 0.01)
        #expect(abs(rect.width / rect.height - 390.0 / 844) < 0.001)
    }

    @Test func aLandscapePictureFillsTheWidthBetweenTheArrows() {
        let rect = PictureLayout.fitted(CGSize(width: 1280, height: 800), in: space, margin: margin)
        #expect(abs(rect.minX - 72) < 0.01 && abs(rect.maxX - 928) < 0.01)
        // In the middle of the room below the bar, as the padded picture is.
        #expect(abs(rect.midY - 416) < 0.01)
    }

    @Test func aTinyPictureIsDrawnAsLargeAsItFits() {
        // `scaledToFit` draws a small picture large, so a click on it lands on it.
        let rect = PictureLayout.fitted(CGSize(width: 16, height: 16), in: space, margin: margin)
        #expect(abs(rect.width - 704) < 0.01 && abs(rect.height - 704) < 0.01)
        #expect(PictureLayout.fitted(.zero, in: space, margin: margin).isEmpty)
        #expect(
            PictureLayout.fitted(CGSize(width: 10, height: 10), in: CGSize(width: 100, height: 50), margin: margin)
                .isEmpty)
    }

    @Test func zoomedThePictureGrowsAboutTheMiddleOfTheViewerAndMoves() {
        let fitted = PictureLayout.fitted(CGSize(width: 1280, height: 800), in: space, margin: margin)
        let shown = PictureLayout.shown(fitted, in: space, scale: 2, offset: CGSize(width: 10, height: -20))
        #expect(abs(shown.width - fitted.width * 2) < 0.01)
        #expect(abs(shown.midX - 510) < 0.01)
        // 16 points below the middle at full size, 32 at twice: `scaleEffect` zooms from the middle.
        #expect(abs(shown.midY - (400 + 32 - 20)) < 0.01)
        #expect(PictureLayout.shown(fitted, in: space, scale: 1, offset: .zero) == fitted)
    }

    @Test func aClickBesideThePictureClosesAndOnItDoesNothing() {
        let picture = CGRect(x: 300, y: 64, width: 400, height: 704)
        func click(
            _ point: CGPoint, keep: CGRect? = picture, zoomed: Bool = false, moved: CGSize = .zero,
            settled: Bool = true, covered: Bool = false
        ) -> PictureClick {
            PictureClick.outcome(
                at: point, keep: keep, isZoomed: zoomed, moved: moved, settled: settled, covered: covered)
        }
        #expect(click(CGPoint(x: 100, y: 400)) == .close)
        #expect(click(CGPoint(x: 500, y: 400)) == .nothing)
        // Still loading: the room it will fill is kept, the spinner in its middle included.
        let room = PictureLayout.room(in: space, margin: margin)
        #expect(click(CGPoint(x: 500, y: 400), keep: room) == .nothing)
        #expect(click(CGPoint(x: 30, y: 400), keep: room) == .close)
        // Zoomed in, nothing closes, even where the backdrop shows.
        #expect(click(CGPoint(x: 100, y: 400), zoomed: true) == .nothing)
        // A drag, as a pan is, isn't a click.
        #expect(click(CGPoint(x: 100, y: 400), moved: CGSize(width: 0, height: 12)) == .nothing)
        #expect(click(CGPoint(x: 100, y: 400), moved: CGSize(width: 3, height: -3)) == .close)
        // The click that closed a menu or brought the window forward.
        #expect(click(CGPoint(x: 100, y: 400), settled: false) == .nothing)
        // The share picker or the Save panel is up: the click only dismisses it.
        #expect(click(CGPoint(x: 100, y: 400), covered: true) == .nothing)
    }

    @Test func aPressIsSettledOnlyAfterTheWindowCameForwardOrAMenuEnded() {
        #expect(PictureClick.isSettled(pressedAt: 10, quietSince: 9))
        // The menu ended, or the window came forward, while this press was being handled.
        #expect(!PictureClick.isSettled(pressedAt: 10, quietSince: 10.01))
        // At the same moment: the press is the one that did it.
        #expect(!PictureClick.isSettled(pressedAt: 10, quietSince: 10))
        #expect(!PictureClick.isSettled(pressedAt: nil, quietSince: 0))
    }

    @Test func theMenuListsItsItemsInOrderAndWaitsForThePicture() {
        let loading = PictureMenu.entries(loaded: false, inChat: true)
        #expect(loading.map(\.item) == [.copy, .saveAs, .share, .openInPreview, .showInChat])
        #expect(loading.map(\.isEnabled) == [false, false, false, false, true])
        let loaded = PictureMenu.entries(loaded: true, inChat: true)
        #expect(loaded.allSatisfy { $0.isEnabled })
        // A picture with no message (one waiting in the message box) has nowhere to show in a chat.
        #expect(
            PictureMenu.entries(loaded: true, inChat: false).map(\.item) == [.copy, .saveAs, .share, .openInPreview])
    }

    @Test func zoomButtonsAreOffAtTheEnds() {
        var zoom = PictureZoom()
        #expect(!zoom.canZoomOut && zoom.canZoomIn)
        zoom.zoomIn()
        #expect(zoom.canZoomOut && zoom.canZoomIn)
        for _ in 0..<10 { zoom.zoomIn() }
        #expect(zoom.scale == PictureZoom.range.upperBound)
        #expect(zoom.canZoomOut && !zoom.canZoomIn)
        for _ in 0..<10 { zoom.zoomOut() }
        #expect(!zoom.canZoomOut)
    }

    #if os(macOS)
        /// The margins the viewer draws with, not a copy: the picture sits in the middle, and the
        /// rectangle a click is judged against is where it's drawn.
        @Test func theViewersMarginsCentreThePicture() {
            let margin = PictureViewer.margin
            #expect(margin.top == margin.bottom && margin.leading == margin.trailing)
            // Forge's phone screenshot in a 1100 × 1050 window, whose picture area is 1100 × 998.
            let rect = PictureLayout.fitted(
                CGSize(width: 390, height: 844), in: CGSize(width: 1100, height: 998), margin: margin)
            #expect(abs(rect.minY - 64) < 0.01 && abs(rect.maxY - 934) < 0.01)
            #expect(abs(rect.midX - 550) < 0.01)
        }

        /// ⌘C reaches the picture through Edit › Copy, which is on only once it has loaded.
        @MainActor @Test func editCopyCopiesThePictureOnceItHasLoaded() {
            let responder = PictureResponder()
            var loaded = false
            var copies = 0
            responder.canCopy = { loaded }
            responder.copyPicture = { copies += 1 }
            let item = NSMenuItem(title: "Copy", action: #selector(PictureResponder.copy(_:)), keyEquivalent: "c")
            #expect(!responder.validateMenuItem(item))
            responder.copy(nil)
            #expect(copies == 0)
            loaded = true
            #expect(responder.validateMenuItem(item))
            responder.copy(nil)
            #expect(copies == 1)
        }
    #endif
}
