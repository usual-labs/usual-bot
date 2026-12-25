import Foundation
import HermesKit
import SwiftUI

#if canImport(AppKit)
    import AppKit
#else
    import UIKit
#endif

/// A link as a reply shows it on iPhone: the same icon, joiner and label as the Mac's text view.
/// The Mac's tests can read the decisions; measuring a symbol's ink uses AppKit or UIKit.
enum InlineLinkDisplay {
    static let object = "\u{FFFC}"
    static let joiner = "\u{2060}"
    static let isolateStart = "\u{2066}"
    static let isolateEnd = "\u{2069}"

    /// Numbers at 17 pt, scaled by size/17.
    struct Metrics: Equatable {
        let size: CGFloat
        var scale: CGFloat { size / 17 }
        var box: CGFloat { (size * 13 / 15 * 100).rounded() / 100 }
        var gap: CGFloat { size * 4 / 15 }
        var bearing: CGFloat { size / 30 }
        var symbol: CGFloat { box * 0.88 }
        /// One slot for every icon: bearing, the widest ink those icons show, and the gap.
        var slot: CGFloat { InlineLinkDisplay.reservedSlot(size: size) }
        var underlineThickness: CGFloat { 1.13 * scale }
        var underlineTop: CGFloat { 2.83 * scale }
        var touchPad: CGFloat { size * 2 / 15 }
        var lineHeight: CGFloat { 22.8 * scale }
        var band: CGFloat { 44 * scale }
        var pressAbove: CGFloat { 16.15 * scale }
        var pressBelow: CGFloat { 6.8 * scale }

        func middle(of label: String, cap: CGFloat, xHeight: CGFloat) -> CGFloat {
            let first = label.first
            let tall = first == "#" || first?.isNumber == true || first?.isUppercase == true
            return tall ? cap / 2 : xHeight / 2
        }
    }

    /// What one link draws: characters, icon and spoken words.
    struct Drawn: Equatable {
        var url: URL
        var written: String
        var link: InlineLink?
        var stored: String
        var shortened: Bool
        var symbol: String?
        var spoken: String
        var weight: Font.Weight
    }

    static func drawn(
        url: URL, written: String, inCell: Bool, status: TrackedLinkStatus?, mine: Bool
    ) -> Drawn {
        let made = InlineLink.make(url: url, written: written)
        guard let made else {
            return Drawn(
                url: url, written: written, link: nil, stored: written, shortened: false, symbol: nil,
                spoken: written, weight: .regular)
        }
        let shortened = made.label != written
        let label: String
        if shortened {
            let shown = inCell && made.kind == .page ? InlineLink.breakable(made.label) : made.label
            label = isolateStart + shown + isolateEnd
        } else {
            label = written
        }
        return Drawn(
            url: url, written: written, link: made, stored: object + joiner + label, shortened: shortened,
            symbol: symbol(for: made, status: status), spoken: spoken(made, written: written, status: status),
            weight: made.kind == .pullRequest ? .semibold : .medium)
    }

    static func symbol(for link: InlineLink, status: TrackedLinkStatus?) -> String {
        switch link.kind {
        case .page: "globe"
        case .issue: "smallcircle.filled.circle"
        case .pullRequest, .linearIssue:
            link.tracked.map { TrackedLinkChip.symbol(for: status?.state, link: $0) } ?? "globe"
        }
    }

    static func color(for link: InlineLink, status: TrackedLinkStatus?, mine: Bool, ink: Color) -> Color {
        if mine { return ink }
        switch link.kind {
        case .page, .issue: return Theme.secondaryInk
        case .pullRequest, .linearIssue:
            return status?.state == .open ? Theme.openLink : TrackedLinkChip.color(for: status?.state)
        }
    }

    static func spoken(_ link: InlineLink, written: String, status: TrackedLinkStatus?) -> String {
        if link.label != written {
            if let tracked = link.tracked { return TrackedLinkChip.spoken(tracked, status) }
            return link.label
        }
        return written
    }

    /// `text` with each web link rewritten as the Mac stores it. Mail, `usualbot://` and files keep
    /// their words, in `ink`, underlined.
    static func shown(
        _ text: AttributedString, size: CGFloat, ink: Color, mine: Bool, inCell: Bool,
        states: [TrackedLink: TrackedLinkStatus]
    ) -> AttributedString {
        var groups: [(url: URL?, range: Range<AttributedString.Index>)] = []
        for run in text.runs {
            let url = run[DetectedTextAttribute.self] == nil ? run.link : nil
            if let last = groups.last, last.url == url, url != nil {
                groups[groups.count - 1].range = last.range.lowerBound..<run.range.upperBound
            } else {
                groups.append((url, run.range))
            }
        }
        var result = AttributedString()
        for group in groups {
            if let url = group.url {
                result += rewrite(
                    text[group.range], url: url, size: size, ink: ink, mine: mine, inCell: inCell, states: states)
            } else {
                result += text[group.range]
            }
        }
        return result
    }

    private static func rewrite(
        _ slice: AttributedSubstring, url: URL, size: CGFloat, ink: Color, mine: Bool, inCell: Bool,
        states: [TrackedLink: TrackedLinkStatus]
    ) -> AttributedString {
        let written = String(slice.characters).replacingOccurrences(of: "\u{2028}", with: "\n")
        let status = TrackedLink(url: url).flatMap { states[$0] }
        let drawn = drawn(url: url, written: written, inCell: inCell, status: status, mine: mine)
        let value = WrittenLinkValue(
            url: url, written: written, shortened: drawn.shortened, spoken: drawn.spoken)
        if drawn.link == nil {
            var kept = AttributedString(slice)
            for run in kept.runs {
                kept[run.range].foregroundColor = ink
                kept[run.range].underlineStyle = .single
                kept[run.range].link = url
                kept[run.range][WrittenLinkAttribute.self] = value
            }
            return kept
        }
        var first = AttributeContainer()
        if let run = slice.runs.first { first = run.attributes }
        first.link = url
        first.foregroundColor = ink
        first.underlineStyle = nil
        first[WrittenLinkAttribute.self] = value
        let id = url.absoluteString + "\u{1E}" + written
        var piece = AttributedString()
        var icon = AttributedString(object)
        var iconAttrs = first
        iconAttrs.font = .system(size: Metrics(size: size).box)
        iconAttrs.foregroundColor = .clear
        iconAttrs[InlineLinkRunKey.self] = InlineLinkRunAttribute(
            id: id, role: .icon, symbol: drawn.symbol ?? "globe", weight: drawn.weight,
            label: drawn.link?.label ?? written, mine: mine)
        icon.setAttributes(iconAttrs)
        piece += icon
        var join = AttributedString(joiner)
        join.setAttributes(first)
        piece += join
        let labelText = drawn.shortened ? String(drawn.stored.dropFirst(2)) : written
        var label = AttributedString(labelText)
        var labelAttrs = first
        labelAttrs.underlineStyle = nil
        labelAttrs[InlineLinkRunKey.self] = InlineLinkRunAttribute(
            id: id, role: .label, symbol: drawn.symbol ?? "globe", weight: drawn.weight,
            label: drawn.link?.label ?? written, mine: mine)
        label.setAttributes(labelAttrs)
        piece += label
        return piece
    }

    /// The reply as VoiceOver should read it: no object, joiner or isolate marks.
    static func reading(_ text: AttributedString) -> String {
        var words = ""
        var lastSpoken: String?
        for run in text.runs {
            if let link = run[WrittenLinkAttribute.self], link.shortened {
                if lastSpoken != link.spoken + link.written {
                    words += link.spoken
                    lastSpoken = link.spoken + link.written
                }
            } else {
                lastSpoken = nil
                words += String(text[run.range].characters)
                    .replacingOccurrences(of: object, with: "")
                    .replacingOccurrences(of: joiner, with: "")
                    .replacingOccurrences(of: isolateStart, with: "")
                    .replacingOccurrences(of: isolateEnd, with: "")
            }
        }
        return words
    }

    static func hasWrittenLinks(_ text: AttributedString) -> Bool {
        text.runs.contains { $0[WrittenLinkAttribute.self] != nil }
    }

    /// The words Find searches: a shortened link as its address, anything else as shown, with
    /// where each part sits in the shown text.
    static func written(in text: AttributedString) -> (
        string: String, parts: [(written: NSRange, stored: NSRange, whole: Bool)]
    ) {
        var string = ""
        var parts: [(written: NSRange, stored: NSRange, whole: Bool)] = []
        let plain = String(text.characters) as NSString
        var cursor = text.startIndex
        var utf16 = 0
        for run in text.runs {
            let piece = String(text[run.range].characters)
            let length = (piece as NSString).length
            let stored = NSRange(location: utf16, length: length)
            if let link = run[WrittenLinkAttribute.self], link.shortened {
                if parts.last?.whole == true, parts.last?.stored.location == stored.location {
                    // same link continues across runs
                }
                if let last = parts.last, last.whole,
                    (string as NSString).substring(with: last.written) == link.written,
                    last.stored.location + last.stored.length == stored.location
                {
                    let grown = NSRange(
                        location: last.stored.location, length: last.stored.length + stored.length)
                    parts[parts.count - 1].stored = grown
                } else {
                    let start = (string as NSString).length
                    string += link.written
                    parts.append((NSRange(location: start, length: (link.written as NSString).length), stored, true))
                }
            } else {
                let stripped =
                    piece
                    .replacingOccurrences(of: object, with: "")
                    .replacingOccurrences(of: joiner, with: "")
                    .replacingOccurrences(of: isolateStart, with: "")
                    .replacingOccurrences(of: isolateEnd, with: "")
                let start = (string as NSString).length
                string += stripped
                parts.append((NSRange(location: start, length: (stripped as NSString).length), stored, false))
            }
            utf16 += length
            cursor = run.range.upperBound
        }
        _ = cursor
        _ = plain
        return (string, parts)
    }

    /// A Find range in the written words, as a range in the shown text. A match inside a
    /// shortened address takes the whole link.
    static func stored(_ range: NSRange, in parts: [(written: NSRange, stored: NSRange, whole: Bool)]) -> NSRange? {
        var lower: Int?
        var upper: Int?
        for part in parts {
            let overlap = NSIntersectionRange(range, part.written)
            guard overlap.length > 0 || (range.length == 0 && NSLocationInRange(range.location, part.written))
            else { continue }
            if part.whole {
                lower = min(lower ?? part.stored.location, part.stored.location)
                upper = max(upper ?? NSMaxRange(part.stored), NSMaxRange(part.stored))
            } else {
                let start = part.stored.location + max(overlap.location - part.written.location, 0)
                let end = start + overlap.length
                lower = min(lower ?? start, start)
                upper = max(upper ?? end, end)
            }
        }
        guard let lower, let upper, upper >= lower else { return nil }
        return NSRange(location: lower, length: upper - lower)
    }

    /// Menu header: title then state and repository, or the label.
    static func menuHeader(url: URL, written: String, status: TrackedLinkStatus?) -> (title: String, detail: String) {
        let made = InlineLink.make(url: url, written: written)
        let label = made?.label ?? written
        let repo = repository(of: url)
        if let status, !status.title.isEmpty {
            let detail = [status.name, repo].compactMap { $0 }.joined(separator: " · ")
            return (status.title, detail)
        }
        if let repo, made?.kind == .pullRequest || made?.kind == .issue { return (label, repo) }
        return (label, "")
    }

    /// Bearing, the widest ink of the icons a reply can show, and the gap. The same width for
    /// every icon, so each label starts at one distance and `TableZoom` can assume it.
    static func reservedSlot(size: CGFloat) -> CGFloat {
        let metrics = Metrics(size: size)
        return metrics.bearing + widestInk(size: size) + metrics.gap
    }

    /// The widest ink among a globe, an issue's circle and a pull request's arrows, at `size`.
    static func widestInk(size: CGFloat) -> CGFloat {
        let symbols = ["globe", "smallcircle.filled.circle", "arrow.triangle.pull", "arrow.triangle.merge"]
        return symbols.map { inkWidth(of: $0, size: size, pull: $0.hasPrefix("arrow.triangle")) }.max()
            ?? Metrics(size: size).box
    }

    /// A symbol's ink across, measured from its pixels: the image is wider than a narrow arrow.
    static func inkWidth(of symbol: String, size: CGFloat, pull: Bool) -> CGFloat {
        symbolInk(of: symbol, size: size, pull: pull).width
    }

    /// Where a symbol's ink sits in its image, so the gap before the label can be the same
    /// for a narrow arrow and a globe.
    struct SymbolInk: Equatable {
        var imageWidth: CGFloat
        var minX: CGFloat
        var width: CGFloat
    }

    static func symbolInk(of symbol: String, size: CGFloat, pull: Bool) -> SymbolInk {
        let metrics = Metrics(size: size)
        let key = "\(symbol) \(metrics.symbol) \(pull)"
        inkLock.lock()
        let known = inkCache[key]
        inkLock.unlock()
        if let known { return known }
        let found =
            measureInk(symbol, pointSize: metrics.symbol, pull: pull)
            ?? SymbolInk(imageWidth: metrics.box, minX: 0, width: metrics.box)
        inkLock.lock()
        inkCache[key] = found
        inkLock.unlock()
        return found
    }

    private static let inkLock = NSLock()
    nonisolated(unsafe) private static var inkCache: [String: SymbolInk] = [:]

    private static func measureInk(_ symbol: String, pointSize: CGFloat, pull: Bool) -> SymbolInk? {
        #if canImport(AppKit)
            let weight: NSFont.Weight = pull ? .semibold : .medium
            let configuration = NSImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
            guard
                let image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?
                    .withSymbolConfiguration(configuration)
            else { return nil }
            let imageWidth = image.size.width
            let scale: CGFloat = 4
            let width = Int((image.size.width * scale).rounded(.up))
            let height = Int((image.size.height * scale).rounded(.up))
            guard width > 0, height > 0,
                let bitmap = NSBitmapImageRep(
                    bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height, bitsPerSample: 8,
                    samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                    bytesPerRow: 0, bitsPerPixel: 0),
                let context = NSGraphicsContext(bitmapImageRep: bitmap)
            else { return nil }
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = context
            image.draw(in: NSRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
            NSGraphicsContext.restoreGraphicsState()
            var columns: [Int] = []
            for y in 0..<height {
                for x in 0..<width where (bitmap.colorAt(x: x, y: y)?.alphaComponent ?? 0) > 0.25 {
                    columns.append(x)
                }
            }
            guard let left = columns.min(), let right = columns.max() else { return nil }
            return SymbolInk(
                imageWidth: imageWidth, minX: CGFloat(left) / scale,
                width: CGFloat(right + 1 - left) / scale)
        #else
            let weight: UIImage.SymbolWeight = pull ? .semibold : .medium
            let configuration = UIImage.SymbolConfiguration(pointSize: pointSize, weight: weight)
            guard let image = UIImage(systemName: symbol, withConfiguration: configuration) else { return nil }
            let imageWidth = image.size.width
            let scale: CGFloat = 4
            let width = Int((image.size.width * scale).rounded(.up))
            let height = Int((image.size.height * scale).rounded(.up))
            guard width > 0, height > 0 else { return nil }
            var pixels = [UInt8](repeating: 0, count: width * height * 4)
            guard
                let context = CGContext(
                    data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                    space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return nil }
            UIGraphicsPushContext(context)
            image.draw(in: CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
            UIGraphicsPopContext()
            var columns: [Int] = []
            for y in 0..<height {
                for x in 0..<width where pixels[(y * width + x) * 4 + 3] > 64 {
                    columns.append(x)
                }
            }
            guard let left = columns.min(), let right = columns.max() else { return nil }
            return SymbolInk(
                imageWidth: imageWidth, minX: CGFloat(left) / scale,
                width: CGFloat(right + 1 - left) / scale)
        #endif
    }

    static func repository(of url: URL) -> String? {
        guard let host = url.host()?.lowercased(), host == "github.com" || host == "www.github.com" else {
            return nil
        }
        let parts = url.pathComponents.filter { $0 != "/" }
        guard parts.count >= 2 else { return nil }
        return parts[0] + "/" + parts[1]
    }
}

/// The address and words as written, on a shown link's whole range.
struct WrittenLinkAttribute: AttributedStringKey {
    typealias Value = WrittenLinkValue
    static let name = "UsualWrittenLink"
}

struct WrittenLinkValue: Equatable, Hashable {
    var url: URL
    var written: String
    var shortened: Bool
    var spoken: String
}

/// Marks an icon or a label run for the iPhone's text renderer. Ignored on the Mac.
struct InlineLinkRunAttribute: TextAttribute, Hashable {
    enum Role: Hashable { case icon, label }
    var id: String
    var role: Role
    var symbol: String
    var weight: Font.Weight
    var label: String
    var mine: Bool
}

/// The attributed-string key that carries `InlineLinkRunAttribute` into the text.
enum InlineLinkRunKey: AttributedStringKey {
    typealias Value = InlineLinkRunAttribute
    static let name = "UsualInlineLinkRun"
}

extension Theme {
    /// An open pull request's icon in a reply's words. `online` is too faint on the light
    /// bubble (2.6:1); GitHub's own light green is 4.5:1 on it.
    static let openLink = Color(light: 0x1A7F37, dark: 0x1FA971)
}

extension InlineLink {
    /// The pull requests and issues a reply's blocks link to, at most `lookups`.
    static func tracked(in blocks: [MarkdownBlock]) -> [TrackedLink] {
        var found: [TrackedLink] = []
        for block in blocks {
            switch block {
            case .paragraph(let text), .heading(_, let text), .listItem(_, _, let text), .quote(let text):
                tracked(in: text, into: &found, limit: lookups)
            case .table(let table):
                for cell in table.header + table.rows.flatMap({ $0 }) {
                    tracked(in: cell, into: &found, limit: lookups)
                }
            default: continue
            }
        }
        return found
    }
}
