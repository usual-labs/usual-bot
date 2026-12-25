import CoreGraphics
import Foundation

/// Which link a touch belongs to. Link rectangles are per line, already padded; `point` is in the
/// same space. Platform-free so the Mac's tests can run it.
enum InlineLinkHit {
    struct Line: Equatable, Sendable {
        /// The link this piece belongs to.
        var id: String
        /// Icon and label on this line, padded.
        var rect: CGRect
        /// The line's vertical middle, for the 44 pt band.
        var midY: CGFloat
        /// The line's height; the band is centred on `midY`.
        var height: CGFloat
    }

    /// A touch within a `band` centred on each line. Two links on consecutive lines: the nearer
    /// line. Two on one line: the middle of the gap between them. Outside every band: nil.
    static func link(at point: CGPoint, lines: [Line], band: CGFloat = 44) -> String? {
        let half = band / 2
        var hits: [(id: String, distance: CGFloat, line: Line)] = []
        for line in lines {
            guard abs(point.y - line.midY) <= half else { continue }
            hits.append((line.id, abs(point.y - line.midY), line))
        }
        guard !hits.isEmpty else { return nil }
        let nearest = hits.map(\.distance).min() ?? 0
        let close = hits.filter { abs($0.distance - nearest) < 0.5 }
        let sameLine = close.filter { abs($0.line.midY - (close.first?.line.midY ?? 0)) < 0.5 }
        if sameLine.count == 1 {
            let only = sameLine[0].line
            return horizontal(point, hits: only, among: lines.filter { abs($0.midY - only.midY) < 0.5 })
                ? only.id : nil
        }
        if sameLine.count > 1 {
            let ordered = sameLine.map(\.line).sorted { $0.rect.minX < $1.rect.minX }
            for (index, line) in ordered.enumerated() {
                let left: CGFloat
                let right: CGFloat
                if index == 0 {
                    left = line.rect.minX
                } else {
                    left = (ordered[index - 1].rect.maxX + line.rect.minX) / 2
                }
                if index == ordered.count - 1 {
                    right = line.rect.maxX
                } else {
                    right = (line.rect.maxX + ordered[index + 1].rect.minX) / 2
                }
                if point.x >= left && point.x <= right { return line.id }
            }
            return nil
        }
        return close.first?.id
    }

    /// Whether `point` is on this link's padded rectangle, or in its band and not past a neighbour.
    private static func horizontal(_ point: CGPoint, hits line: Line, among neighbours: [Line]) -> Bool {
        let ordered = neighbours.sorted { $0.rect.minX < $1.rect.minX }
        guard let index = ordered.firstIndex(of: line) else {
            return point.x >= line.rect.minX && point.x <= line.rect.maxX
        }
        let left = index == 0 ? line.rect.minX : (ordered[index - 1].rect.maxX + line.rect.minX) / 2
        let right =
            index == ordered.count - 1 ? line.rect.maxX : (line.rect.maxX + ordered[index + 1].rect.minX) / 2
        return point.x >= left && point.x <= right
    }

    /// The message's long press begins only when the touch did not start on a link.
    static func messagePressBegins(startedOnLink: Bool) -> Bool { !startedOnLink }
}

/// One open per tap: a second open of the same touch is ignored.
struct InlineLinkOpen: Equatable {
    private(set) var opened = false

    mutating func touchDown() { opened = false }

    mutating func open() -> Bool {
        guard !opened else { return false }
        opened = true
        return true
    }
}
