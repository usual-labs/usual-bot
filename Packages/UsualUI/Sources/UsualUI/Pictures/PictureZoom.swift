import CoreGraphics

/// How far the picture viewer is zoomed into a picture, and where it's moved to.
struct PictureZoom: Equatable {
    var scale: CGFloat = 1
    var offset: CGSize = .zero

    static let range: ClosedRange<CGFloat> = 1...6
    /// Each ⌘+ or ⌘− step.
    static let step: CGFloat = 1.5
    /// A double click or tap zooms this far in, or back out.
    static let doubleTap: CGFloat = 2.5

    var isZoomed: Bool { scale > 1.001 }
    /// Zoom In and Zoom Out are off at the ends.
    var canZoomIn: Bool { scale < Self.range.upperBound - 0.001 }
    var canZoomOut: Bool { isZoomed }

    mutating func zoomIn() { set(scale * Self.step) }

    mutating func zoomOut() { set(scale / Self.step) }

    /// `scale` within its range; at full size the picture is centred again.
    mutating func set(_ scale: CGFloat) {
        self.scale = min(max(scale, Self.range.lowerBound), Self.range.upperBound)
        if !isZoomed { offset = .zero }
    }

    mutating func toggle() {
        if isZoomed { self = PictureZoom() } else { set(Self.doubleTap) }
    }

    /// Moved by `translation`, kept so the picture's edge never comes in past the middle.
    mutating func move(by translation: CGSize, in size: CGSize) {
        guard isZoomed else { return }
        let limit = CGSize(width: size.width * (scale - 1) / 2, height: size.height * (scale - 1) / 2)
        offset = CGSize(
            width: min(max(offset.width + translation.width, -limit.width), limit.width),
            height: min(max(offset.height + translation.height, -limit.height), limit.height))
    }
}
