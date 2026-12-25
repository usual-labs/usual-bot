import CoreGraphics
import Foundation
import SwiftUI

#if canImport(AppKit)
    import AppKit
#endif
#if canImport(UIKit)
    import UIKit
#endif

/// iPhone's wide table: the first column stays put while the rest scrolls, and a fade at the
/// cut edge. The Mac never pins.
enum TablePin {
    static let rightFadeWidth: CGFloat = 32
    static let leftFadeWidth: CGFloat = 28
    /// The right fade is solid card colour from this share of its width.
    static let rightSolidFrom: CGFloat = 0.58
    /// The left fade is solid card colour through this share of its width, from the hairline.
    static let leftSolidThrough: CGFloat = 0.20
    static let capShare: CGFloat = 0.4

    /// Pinned only when the scrolling form is on screen, and never on the Mac's rules.
    static func pins(scrolling: Bool, macRules: Bool) -> Bool {
        scrolling && !macRules
    }

    static func cap(innerWidth: CGFloat) -> CGFloat {
        max(0, innerWidth * capShare)
    }

    /// The pinned column's width: its natural width, held at 40 % of the card's inner width.
    static func columnWidth(natural: CGFloat, innerWidth: CGFloat) -> CGFloat {
        min(natural, cap(innerWidth: innerWidth))
    }

    /// Which fades show, from injected sizes. The 1 pt slack is today's scroll-edge test.
    static func fades(offset: CGFloat, content: CGFloat, container: CGFloat) -> (left: Bool, right: Bool) {
        let left = offset > 1
        let right = offset <= 1 || content - offset - container > 1
        return (left, right)
    }

    /// The Mac's fade, past the inset so a cut in a gap still shows.
    static func macFadeWidth(inset: CGFloat) -> CGFloat {
        inset + 36
    }
}

/// Which table a hold landed on, and the menu group that hold adds.
enum TableHold {
    static let space = "messageHold"
    static let copyTableSymbol = "tablecells"
    static let expandSymbol = "arrow.up.left.and.arrow.down.right"

    /// The card whose frame holds `point`, or `nil` when the press missed every table.
    static func card(at point: CGPoint, frames: [CGRect]) -> Int? {
        frames.firstIndex { $0.contains(point) }
    }

    static func groupTitles(onTable: Bool, canExpand: Bool) -> [[String]] {
        guard onTable else { return [] }
        return [canExpand ? ["Copy Table", "Expand"] : ["Copy Table"]]
    }

    static func menuGroups(onTable: Bool) -> [String] {
        onTable ? ["table", "answer", "words", "rewind"] : ["answer", "words", "rewind"]
    }

    #if canImport(AppKit)
        static func copy(_ table: MarkdownTable, to pasteboard: NSPasteboard) {
            TableClipboard.copy(table, to: pasteboard)
        }
    #elseif canImport(UIKit)
        static func copy(_ table: MarkdownTable, to pasteboard: UIPasteboard) {
            TableClipboard.copy(table, to: pasteboard)
        }
    #endif
}

/// Cards on one message, so a hold can copy or expand the one under the finger with that
/// card's sort. A class, not observed: a frame change must not redraw the row.
@MainActor
final class TableHoldRegistry {
    struct Card {
        var frame: CGRect
        var copy: () -> Void
        var expand: (() -> Void)?
    }

    private var cards: [UUID: Card] = [:]

    func put(_ id: UUID, card: Card) {
        cards[id] = card
    }

    func remove(_ id: UUID) {
        cards[id] = nil
    }

    func card(at point: CGPoint) -> Card? {
        let ordered = Array(cards.values)
        guard let index = TableHold.card(at: point, frames: ordered.map(\.frame)) else { return nil }
        return ordered[index]
    }
}

extension EnvironmentValues {
    @Entry var tableHold: TableHoldRegistry? = nil
}

/// A first-column cell's row and size, so the pinned copy can match the scrolled row.
struct TablePinRow: Equatable {
    var row: Int
    var width: CGFloat
    var height: CGFloat
}

struct TablePinRowsKey: PreferenceKey {
    static let defaultValue: [TablePinRow] = []
    static func reduce(value: inout [TablePinRow], nextValue: () -> [TablePinRow]) {
        value.append(contentsOf: nextValue())
    }
}

#if os(iOS)
    /// Follows the enclosing sideways scroll view. SwiftUI's scroll geometry did not move the pin
    /// on iPhone, and a one-shot observation went stale after the first scroll, so the offset is
    /// read from the `UIScrollView` on each display refresh while the table is on screen.
    struct TableScrollOffsetReader: UIViewRepresentable {
        var onChange: (_ offset: CGFloat, _ content: CGFloat, _ container: CGFloat) -> Void

        func makeUIView(context: Context) -> Probe {
            let probe = Probe()
            probe.onChange = onChange
            probe.isUserInteractionEnabled = false
            probe.backgroundColor = .clear
            return probe
        }

        func updateUIView(_ probe: Probe, context: Context) {
            probe.onChange = onChange
            probe.start()
        }

        final class Probe: UIView {
            var onChange: ((CGFloat, CGFloat, CGFloat) -> Void)?
            private var link: CADisplayLink?
            private var lastOffset: CGFloat = .nan
            private var lastContent: CGFloat = .nan
            private var lastContainer: CGFloat = .nan

            override func didMoveToWindow() {
                super.didMoveToWindow()
                if window == nil { stop() } else { start() }
            }

            func start() {
                guard window != nil else { return }
                if link == nil {
                    let link = CADisplayLink(target: self, selector: #selector(tick))
                    link.add(to: .main, forMode: .common)
                    self.link = link
                }
                tick()
            }

            private func stop() {
                link?.invalidate()
                link = nil
            }

            @objc private func tick() {
                guard let scroll = enclosingScroll() else { return }
                let offset = scroll.contentOffset.x + scroll.adjustedContentInset.left
                let content = scroll.contentSize.width
                let container = scroll.bounds.width
                guard offset != lastOffset || content != lastContent || container != lastContainer else { return }
                lastOffset = offset
                lastContent = content
                lastContainer = container
                onChange?(offset, content, container)
            }

            private func enclosingScroll() -> UIScrollView? {
                var view: UIView? = self
                while let current = view {
                    if let scroll = current as? UIScrollView, scroll.contentSize.width > scroll.bounds.width + 1 {
                        return scroll
                    }
                    view = current.superview
                }
                return nil
            }
        }
    }
    /// The pinned column in its own hosting view, so the scroll reader can move that view.
    /// Touches pass through to the table, which is what scrolls.
    struct TablePinHost<Content: View>: UIViewRepresentable {
        static var identifier: String { "usual.tablePin" }
        var content: Content

        func makeCoordinator() -> Coordinator { Coordinator() }

        func makeUIView(context: Context) -> Shield {
            let host = UIHostingController(rootView: AnyView(content.accessibilityHidden(true)))
            host.view.backgroundColor = .clear
            host.safeAreaRegions = []
            context.coordinator.hosted = host
            let shield = Shield()
            shield.accessibilityIdentifier = Self.identifier
            shield.tag = 0x5442_4C50
            shield.isUserInteractionEnabled = false
            shield.backgroundColor = .clear
            shield.addSubview(host.view)
            host.view.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                host.view.leadingAnchor.constraint(equalTo: shield.leadingAnchor),
                host.view.trailingAnchor.constraint(equalTo: shield.trailingAnchor),
                host.view.topAnchor.constraint(equalTo: shield.topAnchor),
                host.view.bottomAnchor.constraint(equalTo: shield.bottomAnchor),
            ])
            context.coordinator.host = host
            shield.hide()
            return shield
        }

        func updateUIView(_ shield: Shield, context: Context) {
            context.coordinator.hosted?.rootView = AnyView(content.accessibilityHidden(true))
            shield.hide()
        }

        func sizeThatFits(_ proposal: ProposedViewSize, uiView: Shield, context: Context) -> CGSize? {
            context.coordinator.hosted?.sizeThatFits(in: proposal.replacingUnspecifiedDimensions())
        }

        /// A hosting view whose SwiftUI cells stay out of VoiceOver, including after a redraw.
        final class Shield: UIView {
            override func layoutSubviews() {
                super.layoutSubviews()
                hide()
            }

            override var accessibilityElements: [Any]? {
                get { [] }
                set {}
            }

            func hide() {
                isAccessibilityElement = false
                accessibilityElementsHidden = true
                func walk(_ node: UIView) {
                    node.isAccessibilityElement = false
                    node.accessibilityElementsHidden = true
                    node.subviews.forEach(walk)
                }
                subviews.forEach(walk)
            }
        }

        final class Coordinator {
            var host: UIViewController?
            var hosted: UIHostingController<AnyView>?
        }
    }
#else
    /// The Mac never pins, so nothing reads a scroll offset there.
    struct TableScrollOffsetReader: View {
        var onChange: (CGFloat, CGFloat, CGFloat) -> Void
        var body: some View { Color.clear }
    }

    struct TablePinHost<Content: View>: View {
        var content: Content
        var body: some View { content }
    }
#endif
