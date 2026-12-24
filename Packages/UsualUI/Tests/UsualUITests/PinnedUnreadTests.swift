import HermesKit
import Testing

@testable import UsualUI

/// What a pinned tile shows for its chat: on the phone the count sits beside the name and the rim
/// keeps the status; on the Mac (and in the rail) the rim shows one of them, as it always has.
struct PinnedUnreadTests {
    private func marks(
        _ activity: Contact.Activity = .idle, count: Int = 0, marked: Bool = false, phone: Bool
    ) -> UnreadMarks {
        UnreadMarks(activity: activity, unreadCount: count, isMarkedUnread: marked, countBesideName: phone)
    }

    @Test func onThePhoneTheCountSitsBesideTheNameAndTheRimKeepsTheStatus() {
        #expect(marks(count: 3, phone: true) == UnreadMarks(rim: nil, besideName: .count(3), nameIsBold: true))
        #expect(
            marks(.needsYou, count: 3, phone: true)
                == UnreadMarks(rim: .needsYou, besideName: .count(3), nameIsBold: true))
        #expect(
            marks(.working, count: 2, phone: true)
                == UnreadMarks(rim: .working, besideName: .count(2), nameIsBold: true))
        #expect(marks(.working, phone: true) == UnreadMarks(rim: .working, besideName: nil, nameIsBold: false))
        #expect(marks(marked: true, phone: true) == UnreadMarks(rim: nil, besideName: .dot, nameIsBold: true))
        #expect(marks(phone: true) == UnreadMarks(rim: nil, besideName: nil, nameIsBold: false))
        // A count wins over the marked-unread dot.
        #expect(marks(count: 1, marked: true, phone: true).besideName == .count(1))
    }

    @Test func onTheMacTheRimShowsOneMarkAndTheNameGoesBold() {
        #expect(marks(count: 3, phone: false) == UnreadMarks(rim: .count(3), besideName: nil, nameIsBold: true))
        #expect(
            marks(.needsYou, count: 3, phone: false) == UnreadMarks(rim: .needsYou, besideName: nil, nameIsBold: true))
        #expect(
            marks(.working, count: 2, phone: false) == UnreadMarks(rim: .count(2), besideName: nil, nameIsBold: true))
        #expect(marks(.working, phone: false) == UnreadMarks(rim: .working, besideName: nil, nameIsBold: false))
        #expect(marks(marked: true, phone: false) == UnreadMarks(rim: .markedUnread, besideName: nil, nameIsBold: true))
        #expect(marks(phone: false) == UnreadMarks(rim: nil, besideName: nil, nameIsBold: false))
        #expect(marks(.working, marked: true, phone: false).rim == .working)
    }

    /// The name gives way to the mark, and the pair is centred.
    @Test func theNameGivesWayAndTheMarkKeepsItsWidth() {
        let long = NameBesideMark.columns(name: 120, mark: 20, in: 96)
        #expect(long.name == 70)
        #expect(long.nameX == 0)
        #expect(long.markX == 76)
        let short = NameBesideMark.columns(name: 40, mark: 20, in: 96)
        #expect(short.name == 40)
        #expect(short.nameX == 15)
        #expect(short.markX == 61)
        // A tile too narrow for the mark alone still keeps the mark whole.
        let tiny = NameBesideMark.columns(name: 40, mark: 26, in: 30)
        #expect(tiny.name == 0)
        #expect(tiny.markX + 26 == tiny.nameX + 32)
    }
}

#if os(macOS)
    import AppKit
    import SwiftUI

    /// The phone's tile laid out with the Mac's fonts, which the package's tests can draw: a count
    /// beside the name leaves the tile's size as it was.
    @MainActor struct PinnedTileSizeTests {
        final class Frames {
            var tile = CGRect.zero
            var name = CGRect.zero
            var mark = CGRect.zero
        }

        private func layOut(_ contact: Contact, width: CGFloat, zoom: DynamicTypeSize) -> Frames {
            let frames = Frames()
            let view = PinnedTile(contact: contact, members: [], isSelected: false, metrics: .phone) {}
                .frame(width: width)
                .onGeometryChange(for: CGRect.self) {
                    $0.frame(in: .global)
                } action: {
                    frames.tile = $0
                }
                .fixedSize(horizontal: false, vertical: true)
            host(view, width: width, zoom: zoom)
            return frames
        }

        private func host(_ view: some View, width: CGFloat, zoom: DynamicTypeSize) {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 400), styleMask: [.borderless],
                backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            window.contentView = NSHostingView(
                rootView: view.environment(\.windowZoom, zoom).dynamicTypeSize(zoom))
            for _ in 0..<6 {
                window.contentView?.layoutSubtreeIfNeeded()
                RunLoop.main.run(until: Date().addingTimeInterval(0.01))
            }
            window.contentView = nil
        }

        private func contact(_ name: String, count: Int = 0, marked: Bool = false) -> Contact {
            var contact = Contact(id: "atlas", name: name)
            contact.unreadCount = count
            contact.isMarkedUnread = marked
            return contact
        }

        /// `view`'s width offered `width`, laid out in a hosted window like the frames it is compared
        /// with: a laid-out frame is rounded up to the screen's pixels (half points at 2×), and
        /// `fittingSize` to whole points, so the two can differ by half a point at 2×.
        private func laidOutWidth(_ view: some View, in width: CGFloat) -> CGFloat {
            let frames = Frames()
            host(
                view
                    .onGeometryChange(for: CGRect.self) {
                        $0.frame(in: .global)
                    } action: {
                        frames.name = $0
                    }
                    .frame(width: width),
                width: width, zoom: .large)
            return frames.name.width
        }

        /// The name's width in a Mac tile of 76 pt (68 inside its padding), and the whole name's at
        /// each weight.
        private func nameWidths(_ name: String) -> (shown: CGFloat, regular: CGFloat, semibold: CGFloat) {
            let shown = laidOutWidth(TileName(name: name, size: 12, isBold: true), in: 68)
            func whole(_ weight: Font.Weight?) -> CGFloat {
                laidOutWidth(Text(verbatim: name).scaledFont(size: 12, weight: weight).fixedSize(), in: 68)
            }
            return (shown, whole(nil), whole(.semibold))
        }

        /// "Bookkeeper" fits 68 pt at regular (67.3) but not at semibold (70.2): unread, it stays
        /// regular and whole rather than lose letters to the weight.
        @Test func aNameThatOnlyFitsAtRegularStaysRegularAndWhole() {
            let widths = nameWidths("Bookkeeper")
            #expect(widths.regular <= 68 && widths.semibold > 68)
            #expect(widths.shown == widths.regular, "\(widths)")
        }

        @Test func aNameThatFitsAtSemiboldIsSemibold() {
            let widths = nameWidths("Translator")
            #expect(widths.semibold - widths.regular > 2, "\(widths)")
            #expect(widths.shown == widths.semibold, "\(widths)")
        }

        /// The tile's line, with a long name: 96 pt inside a 104 pt tile's padding.
        @Test(arguments: [3, 128])
        func aLongNameIsCutAndTheCountIsWhole(count: Int) {
            let frames = Frames()
            let width: CGFloat = 96
            host(
                NameBesideMark {
                    Text(verbatim: "Wall of Decks 4").font(.system(size: 16)).lineLimit(1)
                        .onGeometryChange(for: CGRect.self) {
                            $0.frame(in: .global)
                        } action: {
                            frames.name = $0
                        }
                    ContactIndicator(needsYou: false, unreadCount: count)
                        .onGeometryChange(for: CGRect.self) {
                            $0.frame(in: .global)
                        } action: {
                            frames.mark = $0
                        }
                }
                .frame(width: width),
                width: width, zoom: .large)
            let markWidth = laidOutWidth(ContactIndicator(needsYou: false, unreadCount: count).fixedSize(), in: width)
            #expect(frames.mark.width == markWidth)
            #expect(frames.mark.minX >= 0 && frames.mark.maxX <= width)
            #expect(frames.name.minX >= 0)
            #expect(frames.mark.minX - frames.name.maxX == NameBesideMark.gap)
            let wholeName = Text(verbatim: "Wall of Decks 4").font(.system(size: 16)).fixedSize()
            #expect(frames.name.width < laidOutWidth(wholeName, in: width))
            // The count is centred on the name's line.
            #expect(abs(frames.mark.midY - frames.name.midY) < 0.5)
        }

        @Test(arguments: [104, 140] as [CGFloat])
        func aCountLeavesTheTileAsItWas(width: CGFloat) {
            for zoom in [DynamicTypeSize.small, .large, .xxxLarge] {
                for name in ["Atlas", "Wall of Decks 4 and a much longer name"] {
                    let plain = layOut(contact(name), width: width, zoom: zoom).tile.size
                    #expect(plain.width == width)
                    #expect(plain.height > 0)
                    for unread in [contact(name, count: 3), contact(name, count: 128), contact(name, marked: true)] {
                        let tile = layOut(unread, width: width, zoom: zoom).tile.size
                        #expect(tile == plain, "\(name) at \(width) pt, \(zoom)")
                    }
                }
            }
        }
    }
#endif
