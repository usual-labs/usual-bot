import SwiftUI

/// A reply as a chat draws it: its words in bubbles, each table on a card of its own between them.
enum ReplySegment: Equatable {
    case text([MarkdownBlock])
    case table(MarkdownTable)

    /// Splits a reply's blocks at each table: what comes before, the table, what comes after.
    /// A table inside a list item or a quote is a table block of its own too (Foundation's parser
    /// gives its cells a table of their own), so it breaks out of the list the same way.
    static func split(_ blocks: [MarkdownBlock]) -> [ReplySegment] {
        var segments: [ReplySegment] = []
        for block in blocks {
            if case .table(let table) = block {
                segments.append(.table(table))
            } else if case .text(let run) = segments.last {
                segments[segments.count - 1] = .text(run + [block])
            } else {
                segments.append(.text([block]))
            }
        }
        return segments
    }

    static func hasTable(_ blocks: [MarkdownBlock]) -> Bool {
        blocks.contains { if case .table = $0 { true } else { false } }
    }

    /// The words Find counts in this part (`FindText`): each block's, each cell's.
    var findableTexts: [String] {
        switch self {
        case .table(let table): FindText.reply([.table(table)])
        case .text(let blocks): FindText.reply(blocks)
        }
    }

    /// The parts Find outlines when it jumps to the message, and the one the jump lands on: each
    /// part that holds the phrase, the first of them taking the jump; the first part alone when
    /// nothing names a phrase (a search result, a link to the message) or none holds it.
    static func found(in segments: [ReplySegment], matching: ((String) -> Bool)?) -> (
        outlined: Set<Int>, jump: Int
    ) {
        let holding = matching.map { matching in
            segments.indices.filter { segments[$0].findableTexts.contains(where: matching) }
        }
        guard let holding, let first = holding.first else { return ([0], 0) }
        return (Set(holding), first)
    }
}

/// A reply in a chat or room: one bubble when it has no table, as it always was; otherwise its
/// words and tables in turn, a bubble, a card, a bubble, all one message (its actions, reactions
/// and VoiceOver group are the row's, around this).
struct SplitReply: View {
    let text: String
    var joinsAbove = false
    var joinsBelow = false
    /// The message's item when search just jumped to it, to outline the part that matched.
    var found: Int? = nil
    @Environment(\.detectedText) private var detectedText
    @Environment(\.tablesMatchBubbles) private var matchesBubbles
    @Environment(\.bubblesOnGlass) private var onGlass
    private var foundWords = FoundWords()

    init(text: String, joinsAbove: Bool = false, joinsBelow: Bool = false, found: Int? = nil) {
        self.text = text
        self.joinsAbove = joinsAbove
        self.joinsBelow = joinsBelow
        self.found = found
    }

    /// Between a card and what's either side of it.
    static let cardGap: CGFloat = 16

    var body: some View {
        // The remembered parse `MarkdownView` reads too: splitting doesn't parse again.
        let blocks = MarkdownBlock.blocks(of: text)
        if ReplySegment.hasTable(blocks) {
            split(blocks)
        } else if PictureRun.isBarePile(blocks),
            ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles)
        {
            // A pile alone has no bubble; the Mac chat already draws none, so it keeps `AgentBubble`.
            MarkdownView(text)
        } else {
            AgentBubble(joinsAbove: joinsAbove, joinsBelow: joinsBelow, found: found) { MarkdownView(text) }
        }
    }

    private var items: [DetectedItem] {
        guard let detectedText, detectedText.text == text else { return [] }
        return detectedText.items
    }

    private func split(_ blocks: [MarkdownBlock]) -> some View {
        let items = items
        let segments = ReplySegment.split(
            items.isEmpty ? blocks : DetectedText.marked(blocks, source: text, items: items))
        let highlight = found == nil ? nil : foundWords.highlight
        let foundAt = ReplySegment.found(in: segments, matching: highlight.map { h in { !h.ranges(in: $0).isEmpty } })
        let outlined = { (index: Int) in found != nil && foundAt.outlined.contains(index) ? found : nil }
        let firstText = segments.firstIndex { if case .text = $0 { true } else { false } }
        let parts = Self.parts(matchesBubbles)
        return parts {
            ForEach(segments.indices, id: \.self) { index in
                Group {
                    switch segments[index] {
                    case .text(let run):
                        textPart(
                            run, index: index, last: segments.count - 1, found: outlined(index),
                            jumpsHere: foundAt.jump == index
                        )
                        // The hover bar sits beside the first text bubble, never over a card.
                        .alignmentGuide(index == firstText ? .messageMiddle : .unusedMessageMiddle) {
                            $0[VerticalAlignment.center]
                        }
                    case .table(let table):
                        TableCard(table: table, found: outlined(index), jumpsHere: foundAt.jump == index)
                    }
                }
                .modifier(ReplyPartFrame(text: text, index: index))
                .padding(.top, index == 0 ? 0 : Self.cardGap)
            }
            .environment(\.stretchesToReplyWidth, matchesBubbles)
        }
        // Its bar goes beside the whole reply: a card reaches past the words.
        .alignmentGuide(.wordsEnd) { $0.width }
        .alignmentGuide(.wordsFoot) { $0.height }
        .detectedTextActions(items)
    }

    /// A text part: a bubble, unless it is only a pile and a bubble would otherwise be drawn.
    @ViewBuilder private func textPart(
        _ run: [MarkdownBlock], index: Int, last: Int, found: Int?, jumpsHere: Bool
    ) -> some View {
        if PictureRun.isBarePile(run), ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles) {
            MarkdownView(blocks: run)
        } else {
            AgentBubble(
                joinsAbove: joinsAbove && index == 0, joinsBelow: joinsBelow && index == last, found: found,
                jumpsHere: jumpsHere
            ) {
                MarkdownView(blocks: run)
            }
        }
    }
}

extension SplitReply {
    /// Whether the reply's last part is a table card, from the remembered parse.
    @MainActor static func endsWithCard(_ text: String) -> Bool {
        if case .table = MarkdownBlock.blocks(of: text).last { true } else { false }
    }
}

/// A message's parts top to bottom, as a `VStack` with `spacing` lays them out, but `afterFirst`
/// between the first and the next: a reply ending in a table card keeps `SplitReply.cardGap` to
/// whatever follows it in the message (its link chips or post cards). A part with nothing to
/// show takes no room and no spacing, and the first explicit guide a part has is the stack's.
struct MessageParts: Layout {
    var spacing: CGFloat
    var afterFirst: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: proposal.width, height: nil)) }
        let tops = Self.tops(sizes.map(\.height), spacing: spacing, afterFirst: afterFirst)
        return CGSize(width: sizes.map(\.width).max() ?? 0, height: (tops.last ?? 0) + (sizes.last?.height ?? 0))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let child = ProposedViewSize(width: bounds.width, height: nil)
        let tops = Self.tops(
            subviews.map { $0.sizeThatFits(child).height }, spacing: spacing, afterFirst: afterFirst)
        for (subview, top) in zip(subviews, tops) {
            subview.place(at: CGPoint(x: bounds.minX, y: bounds.minY + top), anchor: .topLeading, proposal: child)
        }
    }

    func explicitAlignment(
        of guide: VerticalAlignment, in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews,
        cache: inout ()
    ) -> CGFloat? {
        let child = ProposedViewSize(width: bounds.width, height: nil)
        let dimensions = subviews.map { $0.dimensions(in: child) }
        let tops = Self.tops(dimensions.map(\.height), spacing: spacing, afterFirst: afterFirst)
        for (dimension, top) in zip(dimensions, tops) {
            if let value = dimension[explicit: guide] { return bounds.minY + top + value }
        }
        return nil
    }

    /// A message's parts: as they always were (a `VStack`'s layout) unless the reply ends in a
    /// card. One layout either way, so a reply being written keeps its place when a table arrives.
    static func stack(spacing: CGFloat, endsWithCard: Bool) -> AnyLayout {
        endsWithCard
            ? AnyLayout(MessageParts(spacing: spacing, afterFirst: SplitReply.cardGap))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: spacing))
    }

    static func tops(_ heights: [CGFloat], spacing: CGFloat, afterFirst: CGFloat) -> [CGFloat] {
        var tops: [CGFloat] = []
        var y: CGFloat = 0
        for (index, height) in heights.enumerated() {
            if index > 0 { y += index == 1 ? afterFirst : spacing }
            tops.append(y)
            y += height
        }
        return tops
    }
}

extension VerticalAlignment {
    /// Somewhere to send a guide that isn't the message's middle.
    fileprivate static let unusedMessageMiddle = VerticalAlignment(UnusedMiddle.self)

    private enum UnusedMiddle: AlignmentID {
        static func defaultValue(in context: ViewDimensions) -> CGFloat { context[VerticalAlignment.center] }
    }
}

/// A reply's table on a card of its own: the bubbles' fill and corners, as wide as the table
/// needs and no wider than a bubble (the developer's call, December 2026: a card wider than the
/// reply's text read as out of line), with Copy and Expand at its top right. A wider table wraps,
/// then scrolls sideways; Expand shows it whole. A click on a column's header sorts by it.
struct TableCard: View {
    let table: MarkdownTable
    /// `false` in a bubble or a document: no fill of its own, and the table keeps to its width.
    var framed = true
    var found: Int? = nil
    /// Find's jump lands on this card (`SplitReply`).
    var jumpsHere = true
    @State private var sort: TableSort?
    @State private var copied = false
    @Environment(\.messageTextSize) private var messageSize
    @Environment(\.tableViewing) private var viewing
    @Environment(\.bubblesOnGlass) private var onGlass
    @Environment(\.tablesMatchBubbles) private var matchesBubbles
    #if os(iOS)
        @Environment(\.tableHold) private var tableHold
        @State private var holdID = UUID()
    #endif
    #if os(macOS)
        @Environment(\.windowZoom) private var windowZoom
        @Environment(\.messageMenu) private var messageMenu
    #endif
    /// The Mac's widest card (`tablesMatchBubbles`); iPhone's narrowest.
    @Zoomed private var bubble = Theme.bubbleWidth
    @Zoomed private var top = Self.topRoom
    @Zoomed private var bottom = Self.bottomRoom
    @Zoomed private var button: CGFloat = 28

    #if os(macOS)
        static let topRoom: CGFloat = 28
        static let bottomRoom: CGFloat = 14
        static let glyph: CGFloat = 14
    #else
        static let topRoom: CGFloat = 32
        static let bottomRoom: CGFloat = 18
        static let glyph: CGFloat = 16
    #endif

    private var request: TableShowing.Request {
        #if os(macOS)
            let level = Zoom.levels.firstIndex(of: windowZoom) ?? Zoom.actualSize
        #else
            let level = Zoom.actualSize
        #endif
        return TableShowing.Request(table: table, sort: sort, textSize: messageSize, level: level)
    }

    private var inset: CGFloat { framed ? Theme.bubblePadding : 0 }

    /// Mac chat: a 1 pt outline at the reply's width, no fill. Panel and iPhone keep the bubble fill.
    private var outlined: Bool {
        framed && !ReplyLook.drawsBubble(onGlass: onGlass, matchesBubbles: matchesBubbles)
    }
    private var shown: MarkdownTable { table.shown(sortedBy: sort) }
    private var tableFit: TableFit {
        guard framed else { return .inline }
        if matchesBubbles && !outlined { return .card }
        return .cardAtLeast(minimumWidth: bubble)
    }

    var body: some View {
        Group {
            if framed, matchesBubbles, !outlined {
                // As wide as a reply's bubble can be.
                UpToWidth(maximum: bubble) { card }.padding(.trailing, Theme.agentSideRoom)
            } else if outlined {
                card.frame(maxWidth: .infinity, alignment: .leading)
            } else {
                card
            }
        }
        #if DEBUG && os(macOS)
            .task { openForStills() }
        #endif
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Table"))
        .accessibilityActions {
            Button("Copy as CSV") { Clipboard.copy(shown.csv) }
            Button("Copy as Markdown") { Clipboard.copy(shown.markdown) }
        }
    }

    private var card: some View {
        MarkdownTableView(
            table: shown, sort: sort, styled: styled,
            fit: tableFit,
            inset: inset, onSort: { sort = TableSort.next(after: sort, column: $0) }
        )
        .padding(.top, top)
        .padding(.bottom, framed ? bottom : 0)
        .overlay(alignment: .topTrailing) {
            buttons
                // The glyph's right edge on the table's.
                .padding(.trailing, max(0, inset - (button - Self.glyph) / 2))
        }
        .background {
            if outlined {
                RoundedRectangle(cornerRadius: 18)
                    .strokeBorder(Theme.border, lineWidth: 1)
            } else if framed {
                RoundedRectangle(cornerRadius: 18)
                    .fill(onGlass ? AnyShapeStyle(.fill.tertiary) : AnyShapeStyle(Theme.bubble))
            }
        }
        .frame(maxWidth: outlined ? .infinity : nil, alignment: .leading)
        .background {
            if let found { FoundHighlight(item: found, cornerRadius: outlined ? 8 : 24, jumpsHere: jumpsHere) }
        }
        #if os(iOS)
            .background {
                GeometryReader { geo in
                    Color.clear
                    .onAppear { reportHold(geo.frame(in: .named(TableHold.space))) }
                    .onChange(of: geo.frame(in: .named(TableHold.space))) { _, frame in reportHold(frame) }
                    .onChange(of: sort) { _, _ in reportHold(geo.frame(in: .named(TableHold.space))) }
                }
            }
            .onDisappear { tableHold?.remove(holdID) }
        #endif
        #if os(macOS)
            // iPhone has none: a long press there is the message's own menu, and Copy and
            // Expand are on the card.
            .contextMenu { menu }
        #endif
        #if os(macOS)
            .tint(Theme.link)
        #endif
    }

    private func styled(_ text: AttributedString, _ weight: Font.Weight) -> AttributedString {
        MarkdownStyle.styled(text, size: messageSize, weight: weight)
    }

    private var buttons: some View {
        // iPhone: each button's tap area is 44 pt, grown 8 pt past its 28 pt frame. 16 pt
        // between them lets those areas meet without covering each other. The Mac stays at 28.
        #if os(iOS)
            let gap: CGFloat = 16
        #else
            let gap: CGFloat = 0
        #endif
        return HStack(spacing: gap) {
            Button(action: copy) { glyph(copied ? "checkmark" : "doc.on.doc") }
                .macTip(copied ? String(localized: "Copied") : String(localized: "Copy Table"), hint: false)
                .accessibilityLabel(copied ? Text("Copied") : Text("Copy Table"))
            if let viewing {
                Button {
                    viewing.open(request)
                } label: {
                    glyph("arrow.up.left.and.arrow.down.right")
                }
                .macTip("Expand", hint: false)
                .accessibilityLabel(Text("Expand"))
            }
        }
        .buttonStyle(.clickable)
        .foregroundStyle(Theme.secondaryInk)
    }

    private func glyph(_ name: String) -> some View {
        Image(systemName: name)
            .scaledFont(size: Self.glyph)
            .frame(width: button, height: button)
            #if os(iOS)
                // A finger's 44 pt, drawn at 28.
                .contentShape(Rectangle().inset(by: -8))
            #else
                .contentShape(Rectangle())
            #endif
    }

    @ViewBuilder private var menu: some View {
        Button("Copy Table", systemImage: "doc.on.doc", action: copy)
        Button("Copy as CSV") { Clipboard.copy(shown.csv) }
        Button("Copy as Markdown") { Clipboard.copy(shown.markdown) }
        if let viewing {
            Divider()
            Button("Expand", systemImage: "arrow.up.left.and.arrow.down.right") {
                viewing.open(request)
            }
        }
        #if os(macOS)
            if let messageMenu {
                Divider()
                messageMenu.items()
            }
        #endif
    }

    #if DEBUG && os(macOS)
        /// `-demo-table YES` opens the first wide table (seven columns or more) a chat shows, once,
        /// for stills taken from outside the app (the demo's is in Ops).
        @MainActor private static var openedForStills = false

        private func openForStills() {
            guard !Self.openedForStills, UserDefaults.standard.bool(forKey: "demo-table"),
                table.alignments.count >= 7, let viewing
            else { return }
            Self.openedForStills = true
            viewing.open(request)
        }
    #endif

    private func copy() {
        TableClipboard.copy(shown)
        copied = true
        AccessibilityNotification.Announcement(String(localized: "Copied")).post()
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }

    #if os(iOS)
        /// The hold menu copies and expands this card, with the sort it shows now.
        private func reportHold(_ frame: CGRect) {
            tableHold?.put(
                holdID,
                card: TableHoldRegistry.Card(
                    frame: frame, copy: copy,
                    expand: viewing.map { viewing in { viewing.open(request) } }))
        }
    #endif
}
