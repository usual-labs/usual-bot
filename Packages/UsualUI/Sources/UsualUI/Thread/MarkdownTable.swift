import Foundation
import SwiftUI

/// A Markdown table in a reply: a header row and the rows under it, every row as wide as the header.
struct MarkdownTable: Equatable {
    enum Alignment: Equatable { case leading, center, trailing }

    var alignments: [Alignment]
    var header: [AttributedString]
    var rows: [[AttributedString]] = []

    init(_ columns: [PresentationIntent.TableColumn]) {
        alignments = columns.map {
            switch $0.alignment {
            case .center: .center
            case .right: .trailing
            default: .leading
            }
        }
        header = Array(repeating: AttributedString(), count: columns.count)
    }

    /// Adds a run of the table's text to its cell. An empty cell has no run, so its place stays
    /// empty; a row that's new starts with its first run.
    mutating func add(_ text: AttributedString, row: Int?, newRow: Bool, column: Int) {
        guard alignments.indices.contains(column) else { return }
        if row == nil {
            header[column] += text
            return
        }
        if newRow || rows.isEmpty { rows.append(Array(repeating: AttributedString(), count: alignments.count)) }
        rows[rows.count - 1][column] += text
    }

    /// Each row as a line of its cells, for plain text: Select Text, search's excerpt, tests.
    var lines: [String] {
        ([header] + rows).map { $0.map { String($0.characters) }.joined(separator: "  ·  ") }
    }
}

/// A table in a reply: columns that line up, a bold header with a line under it, and faint lines
/// between rows. Long cells wrap; when the columns can't narrow enough to fit, the table scrolls
/// sideways and fades at the edge that has more.
struct MarkdownTableView: View {
    let table: MarkdownTable
    /// The column it's sorted by, which its header marks.
    var sort: TableSort? = nil
    /// Gives a cell's bold, italic and code their fonts, as the rest of the reply.
    let styled: (AttributedString, Font.Weight) -> AttributedString
    /// How wide its columns go (`TableLayout`).
    var fit = TableFit.inline
    /// Room at either side, inside the sideways scroller, so its fade ends at the card's edge
    /// rather than short of it.
    var inset: CGFloat = 0
    /// Between columns, and above and below a cell's words: the expanded view scales them with
    /// its zoom.
    var gap = TableLayout.gap
    var cellPadding: CGFloat = 6
    /// A click on a column's header: sorts by it. `nil`, the headers are words like the rest.
    var onSort: ((Int) -> Void)? = nil
    /// Which rows it draws: the expanded view draws its header row apart, pinned over the rows.
    var part = TablePart.whole
    var headerInk = Theme.ink
    /// Mac: cells are text views a drag selects in. Off, every cell is a `Text`, as the expanded
    /// view's are: its header row is drawn over the rows scrolling under it, and a text view
    /// under it would draw on top.
    var selectable = true
    @Environment(\.messageTextSize) private var messageSize
    /// On a card in a split reply: the table takes the reply's width (`ReplyParts`).
    @Environment(\.stretchesToReplyWidth) private var stretches
    @Environment(\.tablesMatchBubbles) private var matchesBubbles
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.layoutDirection) private var layoutDirection
    /// Mac chat: the fade sits on the pane, not on a bubble fill.
    private var fadeFill: Color {
        ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles) ? Theme.bubble : Theme.pane
    }
    /// The scrolling form is only chosen when the table doesn't fit, so at rest there is more to
    /// the right until a scroll says otherwise. It started false, so the fade stayed off until a scroll.
    @State private var moreToTheRight = true
    @State private var moreToTheLeft = false
    @State private var innerWidth: CGFloat = 0
    @State private var pinRows: [TablePinRow] = []
    @State private var words = TableWordMinimums()
    /// Find's phrase: on the Mac the headers are `Text`; on iPhone every cell is.
    private var foundWords = FoundWords()

    init(
        table: MarkdownTable, sort: TableSort? = nil,
        styled: @escaping (AttributedString, Font.Weight) -> AttributedString, fit: TableFit = .inline,
        inset: CGFloat = 0, gap: CGFloat = TableLayout.gap, cellPadding: CGFloat = 6,
        onSort: ((Int) -> Void)? = nil, part: TablePart = .whole, headerInk: Color = Theme.ink,
        selectable: Bool = true
    ) {
        self.table = table
        self.sort = sort
        self.styled = styled
        self.fit = fit
        self.inset = inset
        self.gap = gap
        self.cellPadding = cellPadding
        self.onSort = onSort
        self.part = part
        self.headerInk = headerInk
        self.selectable = selectable
    }

    var body: some View {
        if case .fixed(let widths) = fit {
            // Widths worked out by the caller, who scrolls it whichever way it needs.
            cells(TableLayout(columns: table.alignments.count, narrowestIsIdeal: false, fixed: widths))
                .padding(.horizontal, inset)
        } else {
            fitting
        }
    }

    private var fitting: some View {
        // The narrowest the columns go is the first form's ideal width, so it's picked whenever
        // wrapping makes the table fit, and the scrolling form only when it can't.
        ViewThatFits(in: .horizontal) {
            cells(layout(narrowestIsIdeal: true)).padding(.horizontal, inset)
            scrollingForm
        }
    }

    /// The scrolling form: picked by `ViewThatFits` when the wrapping form's minimums don't fit.
    @ViewBuilder private var scrollingForm: some View {
        let pinning = TablePin.pins(scrolling: true, macRules: TableLayout.macRules)
        ScrollView(.horizontal) {
            cells(layout(narrowestIsIdeal: false, scrolling: true), pinning: pinning)
                .padding(.horizontal, inset)
                .background {
                    if pinning {
                        TableScrollOffsetReader { offset, content, container in
                            let edges = TablePin.fades(offset: offset, content: content, container: container)
                            moreToTheLeft = edges.left
                            moreToTheRight = edges.right
                        }
                    }
                }
        }
        // Outside the scroller, so the offset never moves it. A pin drawn in the content
        // scrolled away: that content is not redrawn when only the offset changes.
        .overlay(alignment: layoutDirection == .rightToLeft ? .topTrailing : .topLeading) {
            if pinning {
                let width = (pinRows.map(\.width).max() ?? 0) + inset
                let height = pinRows.map(\.height).reduce(0, +)
                TablePinHost(content: pinnedColumn)
                    .frame(width: max(width, 1), height: max(height, 1), alignment: .topLeading)
            }
        }
        .scrollIndicators(.hidden)
        .onScrollGeometryChange(for: TableScrollPlace.self) { geometry in
            // This form is only on screen when the table doesn't fit, so at the start there is
            // more to the right even if the first geometry reading says the sizes match.
            let edges = TablePin.fades(
                offset: geometry.contentOffset.x, content: geometry.contentSize.width,
                container: geometry.containerSize.width)
            return TableScrollPlace(offset: geometry.contentOffset.x, left: edges.left, right: edges.right)
        } action: { _, place in
            moreToTheLeft = place.left
            moreToTheRight = place.right
        }
        .onGeometryChange(for: CGFloat.self, of: \.size.width) { width in
            innerWidth = max(0, width - 2 * inset)
        }
        .onPreferenceChange(TablePinRowsKey.self) { rows in
            // A scroll can report no rows for a frame. Keep the last sizes, or the pin drops
            // and the names slide away until the next layout.
            if !rows.isEmpty { pinRows = rows }
        }
        #if os(macOS)
            // The fade the table already draws, a mask at the edge that has more. The Mac goes
            // past the inset so a cut in a gap still shows. Gone at that end of the scroll.
            .mask {
                HStack(spacing: 0) {
                    LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
                    .frame(width: moreToTheLeft ? (matchesBubbles ? TablePin.macFadeWidth(inset: inset) : 28) : 0)
                    Rectangle()
                    LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: moreToTheRight ? (matchesBubbles ? TablePin.macFadeWidth(inset: inset) : 28) : 0)
                }
            }
        #else
            .overlay { if pinning { iphoneFades } }
        #endif
    }

    /// iPhone: the first column, drawn over the scrolled one and kept still against the offset,
    /// on the card's fill so the scrolled cells don't show through. Hidden from VoiceOver: the
    /// cells under it are the ones it reads.
    @ViewBuilder private var pinnedColumn: some View {
        let rows = pinRows.sorted { $0.row < $1.row }
        let width = rows.map(\.width).max() ?? 0
        if width > 0 {
            VStack(spacing: 0) {
                ForEach(rows, id: \.row) { pin in
                    cell(
                        pin.row == 0 ? table.header[0] : table.rows[pin.row - 1][0], row: pin.row, column: 0,
                        isLastRow: pin.row == table.rows.count
                    )
                    .frame(width: pin.width, height: pin.height, alignment: .top)
                    .background(Theme.bubble)
                }
            }
            .overlay(alignment: layoutDirection == .rightToLeft ? .leading : .trailing) {
                Rectangle()
                    .fill(Theme.cardOnGlassEdge)
                    .frame(width: 1)
            }
            .padding(layoutDirection == .rightToLeft ? .trailing : .leading, inset)
            // The inset is part of the pin, or the scrolled words show in that gutter.
            .background(Theme.bubble)
            .accessibilityHidden(true)
        }
    }

    /// iPhone's fades: the card's colour over the cut, not a mask. Right at rest, left once
    /// scrolled, gone at that end of the scroll. The left fade starts after the hairline.
    @ViewBuilder private var iphoneFades: some View {
        let pinWidth = pinRows.map(\.width).max() ?? 0
        let rtl = layoutDirection == .rightToLeft
        HStack(spacing: 0) {
            if rtl {
                trailingFade
                Spacer(minLength: 0)
                if moreToTheLeft {
                    leadingFade
                    Color.clear.frame(width: inset + pinWidth + 1)
                }
            } else {
                if moreToTheLeft {
                    Color.clear.frame(width: inset + pinWidth + 1)
                    leadingFade
                }
                Spacer(minLength: 0)
                trailingFade
            }
        }
        .allowsHitTesting(false)
    }

    @ViewBuilder private var trailingFade: some View {
        if moreToTheRight {
            LinearGradient(
                stops: [
                    .init(color: fadeFill.opacity(0), location: 0),
                    .init(color: fadeFill, location: TablePin.rightSolidFrom),
                    .init(color: fadeFill, location: 1),
                ],
                startPoint: layoutDirection == .rightToLeft ? .trailing : .leading,
                endPoint: layoutDirection == .rightToLeft ? .leading : .trailing
            )
            .frame(width: TablePin.rightFadeWidth)
        }
    }

    @ViewBuilder private var leadingFade: some View {
        LinearGradient(
            stops: [
                .init(color: fadeFill, location: 0),
                .init(color: fadeFill, location: TablePin.leftSolidThrough),
                .init(color: fadeFill.opacity(0), location: 1),
            ],
            startPoint: layoutDirection == .rightToLeft ? .trailing : .leading,
            endPoint: layoutDirection == .rightToLeft ? .leading : .trailing
        )
        .frame(width: TablePin.leftFadeWidth)
    }

    private func layout(narrowestIsIdeal: Bool, scrolling: Bool = false) -> TableLayout {
        var layout = fit.layout(
            columns: table.alignments.count, narrowestIsIdeal: narrowestIsIdeal, scrolling: scrolling, inset: inset)
        let fillsColumn = !ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles)
        layout.fillsPlacedWidth = stretches && (fit == .card || fillsColumn) && !scrolling
        // A column never narrows past its longest word, which then broke mid-letter: the table
        // scrolls sideways instead.
        if layout.keepsWordsWhole {
            layout.minimums = words.minimums(
                of: table, size: messageSize, gap: gap,
                arrow: onSort != nil ? TableLayout.arrowRoom * messageSize / Theme.messageSize : 0)
        }
        if scrolling, innerWidth > 0, TablePin.pins(scrolling: true, macRules: TableLayout.macRules) {
            layout.firstColumnCap = TablePin.cap(innerWidth: innerWidth)
        }
        return layout
    }

    private func cells(_ layout: TableLayout, pinning: Bool = false) -> some View {
        // Rows by their place in the whole table: the header is row 0.
        let rows: Range<Int> =
            switch part {
            case .whole: 0..<(table.rows.count + 1)
            case .header: 0..<1
            case .body: 1..<(table.rows.count + 1)
            }
        return layout {
            ForEach(rows, id: \.self) { row in
                ForEach(table.alignments.indices, id: \.self) { column in
                    cell(
                        row == 0 ? table.header[column] : table.rows[row - 1][column], row: row, column: column,
                        isLastRow: row == table.rows.count
                    )
                    .background {
                        if pinning, column == 0 {
                            GeometryReader { geo in
                                Color.clear.preference(
                                    key: TablePinRowsKey.self,
                                    value: [TablePinRow(row: row, width: geo.size.width, height: geo.size.height)])
                            }
                        }
                    }
                }
            }
        }
    }

    /// A cell's words. A text view on the Mac, as the reply's paragraphs are: a `Text` there
    /// showed the arrow and wouldn't select by dragging, and showed the I-beam over its links. A
    /// header that sorts is a button instead, so a click sorts rather than starting a selection.
    @ViewBuilder private func words(_ text: AttributedString, isHeader: Bool, alignment: MarkdownTable.Alignment)
        -> some View
    {
        #if os(macOS)
            if !selectable || (isHeader && onSort != nil) {
                plainWords(text, isHeader: isHeader, alignment: alignment)
            } else {
                MessageText(content: .cell(text, size: messageSize, isHeader: isHeader, alignment: alignment))
            }
        #else
            plainWords(text, isHeader: isHeader, alignment: alignment)
        #endif
    }

    private func plainWords(_ text: AttributedString, isHeader: Bool, alignment: MarkdownTable.Alignment)
        -> some View
    {
        var shown = styled(text, isHeader ? .semibold : .regular)
        #if os(macOS)
            if let highlight = foundWords.highlight { shown = highlight.marked(shown) }
            return Text(shown)
                .font(.system(size: messageSize))
                .fontWeight(isHeader ? .semibold : nil)
                .foregroundStyle(isHeader ? headerInk : Theme.ink)
                .lineSpacing(Theme.messageLineSpacing * messageSize / Theme.messageSize)
                .multilineTextAlignment(alignment.text)
                .fixedSize(horizontal: false, vertical: true)
        #else
            return InlineLinkReplyText(
                text: shown, ink: isHeader ? headerInk : Theme.ink, inCell: true,
                highlight: foundWords.highlight
            )
            .font(.system(size: messageSize))
            .fontWeight(isHeader ? .semibold : nil)
            .foregroundStyle(isHeader ? headerInk : Theme.ink)
            .lineSpacing(Theme.messageLineSpacing * messageSize / Theme.messageSize)
            .multilineTextAlignment(alignment.text)
            .fixedSize(horizontal: false, vertical: true)
        #endif
    }

    /// What VoiceOver says of a header that sorts: whether the table is sorted by it, and which way.
    private func sortedValue(_ sorted: Bool) -> Text {
        guard onSort != nil else { return Text(verbatim: "") }
        guard sorted, let sort else { return Text("Not sorted") }
        return sort.ascending ? Text("Sorted ascending") : Text("Sorted descending")
    }

    @ViewBuilder private func cell(_ text: AttributedString, row: Int, column: Int, isLastRow: Bool) -> some View {
        let isHeader = row == 0
        if isHeader, let onSort {
            Button {
                onSort(column)
            } label: {
                laidOut(text, row: row, column: column, isLastRow: isLastRow).contentShape(Rectangle())
            }
            .buttonStyle(.clickable)
            // On the button itself: an empty header's button otherwise had no name or value at all.
            .accessibilityLabel(Text(verbatim: Self.headerName(text, column: column)))
            .accessibilityValue(sortedValue(sort?.column == column))
            .accessibilityHint(Text("Sorts the table by this column"))
        } else {
            laidOut(text, row: row, column: column, isLastRow: isLastRow)
        }
    }

    private func laidOut(_ text: AttributedString, row: Int, column: Int, isLastRow: Bool) -> some View {
        let isHeader = row == 0
        let alignment = table.alignments[column]
        let header = Self.headerName(table.header[column], column: column)
        let sorted = isHeader && sort?.column == column
        // A header that sorts keeps room for the arrow whether or not it's sorted, so nothing
        // moves on a click: after the words, or before them in a column aligned to the right.
        let arrowRoom = isHeader && onSort != nil ? TableLayout.arrowRoom * messageSize / Theme.messageSize : 0
        let arrowEdge: Edge.Set = alignment == .trailing ? .leading : .trailing
        return words(text, isHeader: isHeader, alignment: alignment)
            .padding(arrowEdge, arrowRoom)
            .overlay(alignment: alignment == .trailing ? .leading : .trailing) {
                if sorted, let sort {
                    Image(systemName: sort.ascending ? "chevron.up" : "chevron.down")
                        .font(.system(size: 9 * messageSize / Theme.messageSize, weight: .bold))
                        .foregroundStyle(Theme.secondaryInk)
                        .frame(width: arrowRoom, alignment: alignment == .trailing ? .leading : .trailing)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, cellPadding)
            // The gap between columns is inside each cell, so the lines under a row don't break.
            .padding(.trailing, column == table.alignments.count - 1 ? 0 : gap)
            .frame(
                maxWidth: .infinity, maxHeight: .infinity,
                alignment: Alignment(horizontal: alignment.frame, vertical: .top)
            )
            .overlay(alignment: .bottom) {
                if !isLastRow {
                    Rectangle()
                        // Not `Theme.border`, the pane's: on a bubble's #F0F0F0 its #E6E6E6 all
                        // but vanished. A card's edge on glass is see-through, so it shows on the
                        // bubble, the glass and the expanded sheet alike.
                        .fill(isHeader ? Theme.secondaryInk.opacity(0.35) : Theme.cardOnGlassEdge)
                        .frame(height: 1)
                }
            }
            // VoiceOver reads a cell with its column, as tables in other apps do.
            .accessibilityLabel(
                isHeader ? Text(verbatim: header) : Text(verbatim: "\(header): \(String(text.characters))")
            )
            .accessibilityAddTraits(isHeader ? .isHeader : [])
            .accessibilityValue(isHeader ? sortedValue(sorted) : Text(verbatim: ""))
    }
}

extension MarkdownTableView {
    /// A column's name, for VoiceOver: its header, or "Column 2" when the header is empty (as a
    /// table's first column often is).
    nonisolated static func headerName(_ header: AttributedString, column: Int) -> String {
        let name = String(header.characters).trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? String(localized: "Column \(column + 1)") : name
    }
}

/// Whether a sideways-scrolling table has more content past either edge, and how far it has gone.
private struct TableScrollPlace: Equatable {
    var offset: CGFloat
    var left: Bool
    var right: Bool
}

/// Which of a table's rows a `MarkdownTableView` draws.
enum TablePart: Equatable {
    case whole, header, body
}

/// How wide a table's columns go, by where it's drawn.
enum TableFit: Equatable {
    /// In a bubble or a document: each column up to `TableLayout.widest`.
    case inline
    /// On its own card: columns take the room they need before anything wraps. The card is a
    /// bubble wide at most (`TableCard`), so a wider table wraps, then scrolls.
    case card
    /// iPhone's card (`tablesMatchBubbles`): as `card`, and never narrower than `minimumWidth` (a
    /// bubble's widest) when it's offered that much.
    case cardAtLeast(minimumWidth: CGFloat)
    /// The expanded view: widths worked out once (`TableMeasures`) for both parts it draws apart,
    /// the pinned header row and the rows, so their columns line up; nothing is measured to lay
    /// them out.
    case fixed([CGFloat])
}

extension TableFit {
    /// The layout a table drawn this way gets: `scrolling` for its sideways-scrolling form,
    /// `inset` the room at either side inside it.
    func layout(columns: Int, narrowestIsIdeal: Bool, scrolling: Bool = false, inset: CGFloat = 0) -> TableLayout {
        switch self {
        case .inline:
            return TableLayout(columns: columns, narrowestIsIdeal: narrowestIsIdeal)
        case .card:
            // Scrolling, a column keeps today's cap, so one long cell wraps rather than running on.
            return TableLayout(
                columns: columns, narrowestIsIdeal: narrowestIsIdeal, capped: scrolling, fillsWhenWrapping: !scrolling)
        case .cardAtLeast(let minimumWidth):
            return TableLayout(
                columns: columns, narrowestIsIdeal: narrowestIsIdeal, capped: scrolling,
                minimumWidth: scrolling ? 0 : max(0, minimumWidth - 2 * inset))
        case .fixed(let widths):
            return TableLayout(columns: columns, narrowestIsIdeal: narrowestIsIdeal, fixed: widths)
        }
    }
}

extension MarkdownTable.Alignment {
    fileprivate var text: TextAlignment {
        switch self {
        case .leading: .leading
        case .center: .center
        case .trailing: .trailing
        }
    }

    fileprivate var frame: HorizontalAlignment {
        switch self {
        case .leading: .leading
        case .center: .center
        case .trailing: .trailing
        }
    }
}

/// Lays a table's cells out in columns, row after row. Each column is as wide as its widest cell,
/// up to `widest` when `capped`; offered less, wide columns give way first, down to `narrowest`
/// (or the column's own `minimums`: on a Mac reply's card, its longest word, `TableWordMinimums`).
struct TableLayout: Layout {
    let columns: Int
    /// With no width offered, answer the narrowest the table can be rather than its natural width.
    let narrowestIsIdeal: Bool
    var capped = true
    /// Each column's narrowest, used only when `keepsWordsWhole`.
    var minimums: [CGFloat]? = nil
    /// The Mac's rules for a reply's table, both off on iPhone, whose table widths are the
    /// owner's own pick (December 2026). A value, so tests on the Mac lay out iPhone's too.
    /// Stretched, the columns share what's over in proportion; off, the last takes it all.
    var sharesStretch = Self.macRules
    /// A column never narrows past its `minimums` (its longest word), and one held there leaves
    /// the others less; off, each column's narrowest is `narrowest`.
    var keepsWordsWhole = Self.macRules
    /// Wrapping, the table takes all it's offered: its columns, shared out in whole points, can
    /// fall a few short, and a card a bubble wide then ended short of the reply's bubbles.
    var fillsWhenWrapping = false
    /// In a split reply, placed at the reply's width, it takes what's over (`ReplyParts`,
    /// `sharesStretch`); measured, the table is its own width.
    var fillsPlacedWidth = false
    /// Offered more than its columns need, the table is this wide at most what's offered, taking
    /// what's over (`TableFit.cardAtLeast`, `sharesStretch`).
    var minimumWidth: CGFloat = 0
    var fixed: [CGFloat]? = nil
    /// iPhone, scrolling: the first column's widest, held at 40 % of the card's inner width.
    var firstColumnCap: CGFloat? = nil

    #if os(macOS)
        static let macRules = true
    #else
        static let macRules = false
    #endif

    static let widest: CGFloat = 280
    static let narrowest: CGFloat = 90
    static let gap: CGFloat = 16
    /// Beside a header that sorts, for its arrow, at the chat's text size.
    static let arrowRoom: CGFloat = 14

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let widths = filled(placedWidths(proposal.width, subviews), proposal)
        return CGSize(width: widths.reduce(0, +), height: rowHeights(widths, subviews).reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let widths = filled(
            placedWidths(bounds.width, subviews), ProposedViewSize(width: bounds.width, height: proposal.height))
        let heights = rowHeights(widths, subviews)
        var y = bounds.minY
        for (row, height) in heights.enumerated() {
            var x = bounds.minX
            for (column, width) in widths.enumerated() {
                subviews[row * columns + column].place(
                    at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: width, height: height))
                x += width
            }
            y += height
        }
    }

    private func filled(_ widths: [CGFloat], _ proposal: ProposedViewSize) -> [CGFloat] {
        guard fillsPlacedWidth, FillsPlacedWidth.fills(proposal) else { return widths }
        return Self.widened(widths, to: .infinity, offered: proposal.width, toLast: !sharesStretch)
    }

    private func placedWidths(_ offered: CGFloat?, _ subviews: Subviews) -> [CGFloat] {
        if let fixed { return fixed }
        return placedWidths(ideal: naturalWidths(subviews), offered: offered)
    }

    /// The columns' widths from their natural ones (each column's widest cell).
    func placedWidths(ideal: [CGFloat], offered: CGFloat?) -> [CGFloat] {
        if let fixed { return fixed }
        var widths = Self.widths(
            ideal: ideal, capped: capped, minimums: keepsWordsWhole ? minimums : nil,
            narrowestIsIdeal: narrowestIsIdeal, offered: offered, narrowsOthers: keepsWordsWhole)
        if minimumWidth > 0 {
            widths = Self.widened(widths, to: minimumWidth, offered: offered, toLast: !sharesStretch)
        } else if fillsWhenWrapping, let offered, widths != ideal.map({ $0.rounded(.up) }) {
            // Wrapping, the columns already fill it but for the points lost to rounding: the last
            // takes those.
            widths = Self.widened(widths, to: .infinity, offered: offered, toLast: true)
        }
        if let firstColumnCap, !widths.isEmpty {
            widths[0] = min(widths[0], firstColumnCap)
        }
        return widths
    }

    /// `widths` made as wide as `minimumWidth` (at most `offered`). The extra is shared out in
    /// proportion to the columns' widths, so a narrow table stretched to its reply's width keeps
    /// its shape (all of it in the last column read left-heavy), in whole points, the last taking
    /// what rounding leaves. `toLast`, the last column takes all of it, as the expanded view's does.
    static func widened(
        _ widths: [CGFloat], to minimumWidth: CGFloat, offered: CGFloat?, toLast: Bool = false
    ) -> [CGFloat] {
        guard let offered, offered.isFinite, let last = widths.indices.last else { return widths }
        let total = widths.reduce(0, +)
        let extra = max(0, min(minimumWidth, offered) - total)
        guard extra > 0 else { return widths }
        var widened = widths
        if !toLast, total > 0 {
            for column in widths.indices.dropLast() {
                widened[column] += (extra * widths[column] / total).rounded(.down)
            }
        }
        widened[last] += total + extra - widened.reduce(0, +)
        return widened
    }

    private func naturalWidths(_ subviews: Subviews) -> [CGFloat] {
        guard columns > 0 else { return [] }
        var ideal = Array(repeating: CGFloat(0), count: columns)
        for (index, cell) in subviews.enumerated() {
            ideal[index % columns] = max(ideal[index % columns], cell.sizeThatFits(.unspecified).width)
        }
        return ideal
    }

    /// The columns' widths from each column's natural width (`ideal`, its widest cell).
    static func widths(
        ideal natural: [CGFloat], capped: Bool = true, minimums: [CGFloat]? = nil, narrowestIsIdeal: Bool,
        offered: CGFloat?, narrowsOthers: Bool = false
    ) -> [CGFloat] {
        let ideal = natural.map { (capped ? min($0, widest) : $0).rounded(.up) }
        let minimum = ideal.indices.map { column in
            min(
                ideal[column],
                minimums.map { $0.indices.contains(column) ? $0[column].rounded(.up) : narrowest } ?? narrowest)
        }
        guard let offered, offered.isFinite else { return narrowestIsIdeal ? minimum : ideal }
        return fitted(ideal: ideal, minimum: minimum, into: offered, narrowsOthers: narrowsOthers)
    }

    /// One row is as tall as its tallest cell, pinned or scrolled.
    static func rowHeights(cellHeights: [[CGFloat]]) -> [CGFloat] {
        cellHeights.map { $0.max() ?? 0 }
    }

    private func rowHeights(_ widths: [CGFloat], _ subviews: Subviews) -> [CGFloat] {
        guard columns > 0 else { return [] }
        return Self.rowHeights(
            cellHeights: stride(from: 0, to: subviews.count, by: columns).map { start in
                (0..<min(columns, subviews.count - start)).map { column in
                    subviews[start + column].sizeThatFits(ProposedViewSize(width: widths[column], height: nil)).height
                }
            })
    }

    /// Columns narrower than an even share of `width` keep their width; the rest split what's
    /// left evenly, but never below their minimum. `narrowsOthers`, one held at its minimum leaves
    /// the others less, so the table keeps to `width` whenever its minimums fit in it; off (the
    /// expanded view, iPhone), the others keep their share and the table can run past `width`.
    static func fitted(
        ideal: [CGFloat], minimum: [CGFloat], into width: CGFloat, narrowsOthers: Bool = false
    ) -> [CGFloat] {
        guard ideal.reduce(0, +) > width else { return ideal }
        var result = ideal
        var open = Set(ideal.indices)
        var remaining = width
        while !open.isEmpty {
            let share = remaining / CGFloat(open.count)
            var settled = open.filter { ideal[$0] <= share }
            if settled.isEmpty, narrowsOthers {
                settled = open.filter { minimum[$0] >= share.rounded(.down) }
                for index in settled { result[index] = minimum[index] }
            }
            guard !settled.isEmpty else {
                for index in open { result[index] = max(share.rounded(.down), minimum[index]) }
                break
            }
            for index in settled {
                remaining -= result[index]
                open.remove(index)
            }
        }
        return result
    }
}
