import CoreGraphics
import SwiftUI

/// Where the picture viewer draws a picture, worked out the way SwiftUI lays it out: fitted into
/// the space less its margins, then zoomed about the space's middle and moved.
enum PictureLayout {
    /// The rectangle a picture of `pixels` takes at full size: as large as fits inside `space`
    /// less `margin`, keeping its shape, in the middle of what's left. A small picture is drawn
    /// that large too (`scaledToFit`). Empty when the picture or the room has no size.
    static func fitted(_ pixels: CGSize, in space: CGSize, margin: EdgeInsets) -> CGRect {
        let box = room(in: space, margin: margin)
        guard pixels.width > 0, pixels.height > 0, box.width > 0, box.height > 0 else {
            return CGRect(x: box.midX, y: box.midY, width: 0, height: 0)
        }
        let scale = min(box.width / pixels.width, box.height / pixels.height)
        let size = CGSize(width: pixels.width * scale, height: pixels.height * scale)
        return CGRect(
            x: box.midX - size.width / 2, y: box.midY - size.height / 2, width: size.width, height: size.height)
    }

    /// The space less `margin`: where a picture of any shape goes.
    static func room(in space: CGSize, margin: EdgeInsets) -> CGRect {
        CGRect(
            x: margin.leading, y: margin.top,
            width: max(0, space.width - margin.leading - margin.trailing),
            height: max(0, space.height - margin.top - margin.bottom))
    }

    /// `fitted` as it shows at `scale`, zoomed about the middle of `space` (where `scaleEffect`
    /// zooms the padded picture from) and moved by `offset`.
    static func shown(_ fitted: CGRect, in space: CGSize, scale: CGFloat, offset: CGSize) -> CGRect {
        let anchor = CGPoint(x: space.width / 2, y: space.height / 2)
        return CGRect(
            x: anchor.x + (fitted.minX - anchor.x) * scale + offset.width,
            y: anchor.y + (fitted.minY - anchor.y) * scale + offset.height,
            width: fitted.width * scale, height: fitted.height * scale)
    }
}

/// What a click on the Mac viewer's picture area does. Buttons, the name and the arrows sit
/// above that area and take their own clicks, so they never come here.
enum PictureClick: Equatable {
    case close
    case nothing

    /// Further than this between press and release, it was a drag.
    static let slop: CGFloat = 4

    /// A click beside the picture (on the backdrop, outside `keep`: the picture as it shows, or
    /// the "Try Again" box) closes. Nothing closes while zoomed in, whatever the click lands on:
    /// you're looking closely, and a click is how a pan starts. A drag doesn't close, nor does a
    /// click that wasn't meant for the viewer (`settled` false): one that brought the window
    /// forward, closed a menu, or came while the share picker or Save panel was up.
    static func outcome(
        at point: CGPoint, keep: CGRect?, isZoomed: Bool, moved: CGSize, settled: Bool, covered: Bool = false
    ) -> PictureClick {
        guard settled, !covered, !isZoomed, abs(moved.width) <= slop, abs(moved.height) <= slop else { return .nothing }
        if let keep, keep.contains(point) { return .nothing }
        return .close
    }

    /// A press is settled when nothing that steals a click (the window coming forward, a menu
    /// ending) happened at or after it. Both in `ProcessInfo.systemUptime` seconds, as
    /// `NSEvent.timestamp` is.
    static func isSettled(pressedAt: TimeInterval?, quietSince: TimeInterval) -> Bool {
        guard let pressedAt else { return false }
        return pressedAt > quietSince
    }
}

/// The picture's right-click menu on the Mac, and its bar's matching buttons: what's there, in
/// order, and what's on.
enum PictureMenu {
    enum Item: Equatable, CaseIterable {
        case copy, saveAs, share, openInPreview, showInChat
    }

    struct Entry: Equatable {
        let item: Item
        let isEnabled: Bool
    }

    /// Copy, Save As…, Share… and Open in Preview wait for the picture to load; Show in Chat is
    /// there when the picture's message is known.
    static func entries(loaded: Bool, inChat: Bool) -> [Entry] {
        var entries = [Item.copy, .saveAs, .share, .openInPreview].map { Entry(item: $0, isEnabled: loaded) }
        if inChat { entries.append(Entry(item: .showInChat, isEnabled: true)) }
        return entries
    }
}
