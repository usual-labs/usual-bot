import SwiftUI

/// A reply's table opened to read: over the window on the Mac (a sheet on a dark scrim, Close at
/// the top right, a pill with Zoom Out, Zoom In and Copy at the bottom), full screen on iPhone.
/// The cells wrap to the sheet's width, the header row stays put while the rows scroll, and a
/// click on a header sorts by its column.
struct TableViewer: View {
    let showing: TableShowing
    let close: () -> Void

    @State var sort: TableSort?
    @State var zoom: TableZoom
    @State private var copied = false
    /// The width the rows have, which their columns are fitted to: it changes with the window.
    @State private var width: CGFloat = 0
    @State private var measures = TableMeasures()
    /// Where the keys scroll the rows to, and where they are (`Scrolled`, which no view reads).
    @State var position = ScrollPosition()
    @State var scrolledTo = Scrolled()
    #if os(iOS)
        /// Where the rows were when the current swipe began. A scroll that later reaches the top
        /// must not close: only a swipe that started there does.
        @State private var swipe = TableSwipeClose()
    #endif
    #if os(macOS)
        /// When the press on the scrim began (`NSEvent.timestamp`), and when the window last came
        /// forward or a menu ended: a click that did either doesn't close.
        @State var press: TimeInterval?
        @State var quietSince: TimeInterval = 0
        @State var closeFrame: CGRect = .zero
        @State var sheetFrame: CGRect = .zero
    #endif

    init(showing: TableShowing, close: @escaping () -> Void) {
        self.showing = showing
        self.close = close
        _sort = State(initialValue: showing.request.sort)
        var zoom = TableZoom(home: showing.request.level)
        #if DEBUG
            // `-demo-table-zoom 2`: opened that many steps in, for stills taken from outside.
            for _ in 0..<max(0, UserDefaults.standard.integer(forKey: "demo-table-zoom")) { zoom.zoomIn() }
        #endif
        _zoom = State(initialValue: zoom)
    }

    var table: MarkdownTable { showing.request.table }
    var shown: MarkdownTable { table.shown(sortedBy: sort) }
    /// The text's size, which the gaps and padding follow.
    private var textSize: CGFloat { showing.request.textSize * zoom.scale }
    private var ratio: CGFloat { textSize / Theme.messageSize }

    /// The text's size against the chat's standard, which a line's height follows.
    static func lineRatio(textSize: CGFloat, zoom: TableZoom) -> CGFloat { textSize * zoom.scale / Theme.messageSize }

    /// iPhone: a downward swipe closes the expanded table only when it began with the rows at
    /// the top. Far enough, and more down than across, so a sideways scroll of a wide table
    /// stays open. The offset is where the swipe started: a scroll that reaches the top keeps
    /// the table open.
    nonisolated static func swipeCloses(offset: CGFloat, translation: CGSize) -> Bool {
        offset <= 1 && translation.height > 120 && translation.height > abs(translation.width)
    }

    #if os(macOS)
        static let sheetMargin = EdgeInsets(top: 56, leading: 34, bottom: 8, trailing: 34)
        static let tableInset: CGFloat = 32
        static let tableTop: CGFloat = 24
        static let pillButton: CGFloat = 36
    #else
        static let tableInset: CGFloat = 16
        static let tableTop: CGFloat = 8
        static let pillButton: CGFloat = 44
    #endif
    /// The pill's height, and the room under the last row so it scrolls clear of the pill.
    static var pillHeight: CGFloat { pillButton + 8 }
    static let pillGap: CGFloat = 16
    /// Under the pill's glass, so its glyphs read at 4.5:1 over the rows that scroll beneath.
    static let pillBacking = Theme.bubble.opacity(0.85)

    var body: some View {
        #if os(macOS)
            macBody
        #else
            phoneBody
        #endif
    }

    // MARK: - The table

    /// The rows under a header row pinned at the top, drawn on the sheet's fill so nothing shows
    /// through it. Their columns are worked out once per text size (`TableMeasures`): scrolling
    /// runs none of this again, and only the rows on screen are laid out.
    func rows(bottom: CGFloat) -> some View {
        let gap = TableLayout.gap * ratio
        // iPhone measures the scroller after its margins are taken off, and draws the cells
        // with no inset of their own: the same 16 pt then stays on both sides while a wide
        // table scrolls. The Mac keeps the inset inside the sheet's own scroll.
        #if os(iOS)
            let room = max(0, width)
            let cellInset: CGFloat = 0
        #else
            let room = max(0, width - 2 * Self.tableInset)
            let cellInset = Self.tableInset
        #endif
        let columns = measures.columns(
            of: table, size: textSize, gap: gap, arrow: TableLayout.arrowRoom * ratio)
        let widths = TableMeasures.widths(columns, in: room)
        let sideways = widths.reduce(0, +) > room + 0.5
        return ScrollView(sideways ? [.horizontal, .vertical] : .vertical) {
            if width > 0 {
                LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
                    Section {
                        part(.body, widths: widths, gap: gap).padding(.bottom, bottom)
                    } header: {
                        part(.header, widths: widths, gap: gap).background(Theme.bubble)
                    }
                }
            }
        }
        .scrollPosition($position)
        .onScrollGeometryChange(for: Scrolled.Place.self) { geometry in
            Scrolled.Place(
                offset: geometry.contentOffset.y + geometry.contentInsets.top,
                visible: geometry.containerSize.height, content: geometry.contentSize.height)
        } action: { _, place in
            // Kept for the keys, in a box no view reads: scrolling runs no body.
            scrolledTo.place = place
        }
        .onGeometryChange(for: CGFloat.self) {
            $0.size.width
        } action: {
            width = $0
        }
        #if DEBUG
            // Kept at the end as the rows arrive: they're built once the width is known, after
            // the first offset is set.
            .defaultScrollAnchor(UserDefaults.standard.bool(forKey: "demo-table-end") ? .bottom : nil)
        #endif
        .environment(\.messageTextSize, textSize)
        .foregroundStyle(Theme.ink)
        .tint(Theme.link)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Table"))
        #if os(iOS)
            .padding(.horizontal, Self.tableInset)
        #endif
    }

    private func part(_ part: TablePart, widths: [CGFloat], gap: CGFloat) -> some View {
        // iPhone's margin is outside the scroller (`rows`), so the cells themselves have none.
        #if os(iOS)
            let cellInset: CGFloat = 0
        #else
            let cellInset = Self.tableInset
        #endif
        return MarkdownTableView(
            table: shown, sort: sort, styled: { MarkdownStyle.styled($0, size: textSize, weight: $1) },
            fit: .fixed(widths), inset: cellInset, gap: gap, cellPadding: 6 * ratio,
            onSort: { sort = TableSort.next(after: sort, column: $0) }, part: part,
            headerInk: Theme.secondaryInk, selectable: false)
    }

    // MARK: - The pill

    var pill: some View {
        HStack(spacing: 4) {
            pillButton("Zoom Out", "minus.magnifyingglass", TipShortcut("-")) { zoom.zoomOut() }
                .disabled(!zoom.canZoomOut)
            pillButton("Zoom In", "plus.magnifyingglass", TipShortcut("+")) { zoom.zoomIn() }
                .disabled(!zoom.canZoomIn)
            Rectangle().fill(Theme.secondaryInk.opacity(0.35)).frame(width: 1, height: 20)
            pillButton(copied ? "Copied" : "Copy Table", copied ? "checkmark" : "doc.on.doc", TipShortcut("c")) {
                copy()
            }
        }
        .padding(4)
        .glassEffect(.regular, in: Capsule())
        .background(Self.pillBacking, in: Capsule())
        // One shape for the pill: a near miss between two buttons is the pill's.
        .contentShape(Capsule())
    }

    private func pillButton(
        _ title: String.LocalizationValue, _ systemImage: String, _ shortcut: TipShortcut,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .zoomedFont(size: 15, weight: .semibold)
                .foregroundStyle(Theme.ink)
                .zoomedFrame(width: Self.pillButton, height: Self.pillButton)
                .contentShape(Rectangle())
        }
        .buttonStyle(.clickable)
        .tip(String(localized: title), shortcut: shortcut)
        .accessibilityLabel(Text(String(localized: title)))
    }

    var closeButton: some View {
        PictureViewerButton(title: "Close", systemImage: "xmark", shortcut: .escape, action: close)
            .keyboardShortcut(.cancelAction)
            #if os(macOS)
                // On the dark scrim in either appearance: light glass there left its white glyph at
                // 3.3:1 (measured in light mode); dark glass keeps it well over 4.5:1.
                .environment(\.colorScheme, .dark)
            #endif
    }

    @ViewBuilder var menu: some View {
        Button("Copy Table", systemImage: "doc.on.doc", action: copy)
        Button("Copy as CSV") { Clipboard.copy(shown.csv) }
        Button("Copy as Markdown") { Clipboard.copy(shown.markdown) }
        Divider()
        Button("Zoom In", systemImage: "plus.magnifyingglass") { zoom.zoomIn() }.disabled(!zoom.canZoomIn)
        Button("Zoom Out", systemImage: "minus.magnifyingglass") { zoom.zoomOut() }.disabled(!zoom.canZoomOut)
    }

    func copy() {
        TableClipboard.copy(shown)
        copied = true
        AccessibilityNotification.Announcement(String(localized: "Copied")).post()
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }

    // MARK: - iPhone

    #if os(iOS)
        private var phoneBody: some View {
            GeometryReader { proxy in
                VStack(spacing: 0) {
                    HStack {
                        Spacer()
                        closeButton
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    rows(bottom: Self.pillHeight + 32)
                        .padding(.top, Self.tableTop)
                        .overlay(alignment: .bottom) { pill.padding(.bottom, 8) }
                        // A pinch steps the zoom, as ⌘+ and ⌘− do on the Mac.
                        .simultaneousGesture(
                            MagnifyGesture().onEnded { value in
                                if value.magnification > 1.15 { zoom.zoomIn() }
                                if value.magnification < 0.87 { zoom.zoomOut() }
                            }
                        )

                        // Down, once the rows are at the top, closes: a scroll that starts
                        // lower keeps moving the rows, even if it ends at the top. Sideways
                        // stays the table's.
                        .simultaneousGesture(
                            DragGesture(minimumDistance: 24)
                                .onChanged { _ in swipe.moved(offset: scrolledTo.place.offset) }
                                .onEnded { value in
                                    if swipe.ended(translation: value.translation) { close() }
                                })
                }
                .onAppear {
                    let width = proxy.size.width - 2 * Self.tableInset
                    zoom = TableZoom.opening(home: zoom.home) { scale in
                        let size = showing.request.textSize * scale
                        let ratio = size / Theme.messageSize
                        let gap = TableLayout.gap * ratio
                        return TableWords.minimums(table, size: size, gap: gap, arrow: TableLayout.arrowRoom * ratio)
                            .reduce(0, +) <= width
                    }
                }
            }
            .background(Theme.bubble.ignoresSafeArea())
            .accessibilityAction(.escape, close)
        }
    #endif
}

/// Where the expanded rows are scrolled, for the keys that scroll them. A box, not state: it
/// changes on every frame of a scroll, and no view should run again for that.
@MainActor final class Scrolled {
    nonisolated struct Place: Equatable {
        var offset: CGFloat = 0
        var visible: CGFloat = 0
        var content: CGFloat = 0
    }

    var place = Place()

    /// Where a key takes the rows from `place`: a line, a screenful less a line, either end.
    nonisolated enum Step { case lineUp, lineDown, pageUp, pageDown, top, bottom }

    nonisolated static func target(_ step: Step, from place: Place, line: CGFloat) -> CGFloat {
        let end = max(0, place.content - place.visible)
        let page = max(line, place.visible - line)
        let target: CGFloat =
            switch step {
            case .lineUp: place.offset - line
            case .lineDown: place.offset + line
            case .pageUp: place.offset - page
            case .pageDown: place.offset + page
            case .top: 0
            case .bottom: end
            }
        return min(max(0, target), end)
    }
}

/// Where a swipe down on the expanded table began. A scroll that reaches the top stays open:
/// only a swipe that started at the top closes it.
struct TableSwipeClose {
    private(set) var start: CGFloat?

    mutating func moved(offset: CGFloat) {
        if start == nil { start = offset }
    }

    mutating func ended(translation: CGSize) -> Bool {
        defer { start = nil }
        guard let start else { return false }
        return TableViewer.swipeCloses(offset: start, translation: translation)
    }
}
