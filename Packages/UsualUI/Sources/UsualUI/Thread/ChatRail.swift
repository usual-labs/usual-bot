import HermesKit
import SwiftUI

/// A long chat's landmarks: where each day starts, and each of your messages, by how far through
/// the loaded conversation it comes. The Mac draws them as a rail beside the conversation, and
/// iPhone lists them in Go To.
struct ChatOutline: Equatable {
    struct Mark: Equatable, Identifiable {
        enum Kind: Equatable { case day, yours }
        let item: Int
        let kind: Kind
        /// The day ("Yesterday", "Mon, Oct 12"), or a line of your message.
        let title: String
        /// 0 at the oldest loaded item, 1 at the newest.
        let place: Double
        var id: String { "\(kind == .day ? "d" : "y")\(item)" }
    }

    /// A day and your messages in it, for Go To. `day` is `nil` for messages without a date.
    struct Section: Identifiable {
        let day: Mark?
        let yours: [Mark]
        var id: String { day?.id ?? "undated" }
    }

    var marks: [Mark] = []

    init() {}

    init(_ items: [TranscriptItem], now: Date = .now, calendar: Calendar = .current) {
        let last = Double(max(items.count - 1, 1))
        var previous: Date?
        for (index, item) in items.enumerated() {
            let place = Double(index) / last
            if let date = item.date, item.isMessage {
                if previous.map({ !calendar.isDate($0, inSameDayAs: date) }) ?? true {
                    let title = Self.day(date, now: now, calendar: calendar)
                    marks.append(Mark(item: item.id, kind: .day, title: title, place: place))
                }
                previous = date
            }
            if item.isYours {
                let words = ChatFind.plain(of: item).map { $0.count > 80 ? String($0.prefix(80)) + "…" : $0 }
                marks.append(
                    Mark(item: item.id, kind: .yours, title: words ?? String(localized: "Attachment"), place: place))
            }
        }
    }

    /// Enough to see the shape of a chat: more than one day, or a few messages of yours.
    var isWorthShowing: Bool {
        marks.count(where: { $0.kind == .day }) > 1 || marks.count(where: { $0.kind == .yours }) > 2
    }

    var sections: [Section] {
        var sections: [Section] = []
        var day: Mark?
        var yours: [Mark] = []
        for mark in marks {
            if mark.kind == .day {
                if day != nil || !yours.isEmpty { sections.append(Section(day: day, yours: yours)) }
                day = mark
                yours = []
            } else {
                yours.append(mark)
            }
        }
        if day != nil || !yours.isEmpty { sections.append(Section(day: day, yours: yours)) }
        return sections
    }

    /// "Today", "Yesterday", "Monday" within a week, then "Mon, Oct 12", with the year once it's
    /// another year's.
    static func day(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        if calendar.isDate(date, inSameDayAs: now) { return String(localized: "Today") }
        let days = calendar.dateComponents(
            [.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now))
        if days.day == 1 { return String(localized: "Yesterday") }
        if let days = days.day, days > 0, days < 7 { return date.formatted(.dateTime.weekday(.wide)) }
        if calendar.isDate(date, equalTo: now, toGranularity: .year) {
            return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
        }
        return date.formatted(.dateTime.month(.abbreviated).day().year())
    }
}

extension TranscriptItem {
    /// Something said: yours, an agent's or a room member's. A day starts at one of these.
    fileprivate var isMessage: Bool {
        switch content {
        case .user, .assistant, .member, .routine, .botMessage, .background, .pluginCard: true
        default: false
        }
    }
}

/// When the outline must be made again: a transcript is appended to, cut or reloaded.
private struct OutlineKey: Equatable {
    let count: Int
    let first: Int?
    let last: Int?

    init(_ items: [TranscriptItem]) {
        count = items.count
        first = items.first?.id
        last = items.last?.id
    }
}

#if os(macOS)
    /// The rail, only while Labs has it on (`FeatureFlag.chatOutline`): in a long chat its marks
    /// ran together. Off, it's not built at all, and the conversation has its side to itself.
    struct ChatRailSlot: View {
        let finder: ChatFinder
        let items: () -> [TranscriptItem]
        let hasAll: () -> Bool
        @AppStorage(FeatureFlag.chatOutline.key) private var showsOutline = false

        var body: some View {
            if showsOutline { ChatRail(finder: finder, items: items, hasAll: hasAll) }
        }
    }

    /// Mac: a slim rail at the conversation's side, where there's room beside the messages. A line
    /// marks where each day starts and a dot each message of yours; a click goes there. Its top
    /// says when earlier messages aren't loaded.
    struct ChatRail: View {
        let finder: ChatFinder
        let items: () -> [TranscriptItem]
        let hasAll: () -> Bool
        @Environment(\.composerRoom) private var composer
        @State private var outline = ChatOutline()
        @State private var fits = false
        @Environment(\.windowZoom) private var zoom

        /// From the chat's trailing edge to the marks' right edge.
        static let edgeRoom: CGFloat = 26
        /// The marks' widest: the ellipsis over them, which zooms.
        static func marksWidth(_ zoom: DynamicTypeSize) -> CGFloat { Theme.zoomed(16, for: zoom) }

        /// Whether a chat `width` wide has room beside its column for the rail: 70 pt either side of
        /// the column at the window's zoom, as the column grows with it. At a fixed 140 the marks
        /// drew over your bubbles' right ends at 110 % zoom.
        static func fits(chat width: CGFloat, zoom: DynamicTypeSize) -> Bool {
            width >= Theme.zoomed(Theme.columnWidth, for: zoom) + 140
        }

        var body: some View {
            let key = OutlineKey(items())
            let zoom = zoom
            Color.clear
                .onGeometryChange(for: Bool.self) {
                    Self.fits(chat: $0.size.width, zoom: zoom)
                } action: {
                    fits = $0
                }
                .overlay(alignment: .trailing) {
                    if fits, outline.isWorthShowing {
                        RailMarks(outline: outline, partial: !hasAll(), go: finder.go(to:))
                            .padding(.trailing, Self.edgeRoom)
                            .padding(.top, 14)
                            .padding(.bottom, (composer?.height ?? 0) + ComposerFloor.clearance + 18)
                    }
                }
                .onChange(of: key, initial: true) { outline = ChatOutline(items()) }
        }
    }

    private struct RailMarks: View {
        let outline: ChatOutline
        let partial: Bool
        let go: (Int) -> Void

        var body: some View {
            VStack(spacing: 6) {
                if partial {
                    Image(systemName: "ellipsis")
                        .rotationEffect(.degrees(90))
                        .zoomedFont(size: 10, weight: .semibold)
                        .foregroundStyle(Theme.secondaryInk)
                        .zoomedFrame(width: 16, height: 14)
                        .tip("Earlier messages aren't loaded here")
                        .accessibilityLabel(Text("Earlier messages aren't loaded here"))
                }
                GeometryReader { proxy in
                    let height = max(proxy.size.height - 8, 1)
                    ZStack(alignment: .top) {
                        Capsule()
                            .fill(Theme.border)
                            .frame(width: 2)
                            .frame(maxHeight: .infinity)
                            .accessibilityHidden(true)
                        ForEach(outline.marks) { mark in
                            Button {
                                go(mark.item)
                            } label: {
                                shape(mark)
                                    .frame(width: 16, height: 8)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.clickable)
                            .tip(mark.kind == .day ? mark.title : String(localized: "You: \(mark.title)"))
                            .accessibilityLabel(
                                mark.kind == .day ? Text("Go to \(mark.title)") : Text("Your message: \(mark.title)")
                            )
                            .offset(y: mark.place * height)
                        }
                    }
                    .frame(width: 16)
                }
                .frame(width: 16)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(Text("Days and your messages"))
        }

        @ViewBuilder private func shape(_ mark: ChatOutline.Mark) -> some View {
            switch mark.kind {
            case .day:
                Capsule().fill(Theme.secondaryInk).frame(width: 12, height: 2)
            case .yours:
                Circle().fill(Theme.ink.opacity(0.55)).frame(width: 6, height: 6)
            }
        }
    }
#endif

#if os(iOS)
    /// iPhone: Go To, from the chat's menu. Each day of the loaded conversation, and your messages
    /// in it; a tap closes it and shows that place.
    struct ChatOutlineSheet: View {
        let finder: ChatFinder
        let items: [TranscriptItem]
        let hasAll: Bool

        var body: some View {
            let outline = ChatOutline(items)
            NavigationStack {
                List {
                    if !hasAll {
                        Text("Earlier days aren't listed: only recent messages are loaded here.")
                            .scaledFont(size: 13)
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    if outline.marks.isEmpty {
                        Text("Nothing to go to yet.")
                            .foregroundStyle(Theme.secondaryInk)
                    }
                    ForEach(outline.sections) { section in
                        SwiftUI.Section {
                            if let day = section.day {
                                row(day.item) { Label("Start of the day", systemImage: "calendar") }
                            }
                            ForEach(section.yours) { mark in
                                row(mark.item) {
                                    Text(mark.title)
                                        .lineLimit(2)
                                        .accessibilityLabel(Text("Your message: \(mark.title)"))
                                }
                            }
                        } header: {
                            Text(section.day?.title ?? String(localized: "Your messages"))
                        }
                    }
                }
                .navigationTitle("Go To")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") { finder.showsOutline = false }
                    }
                }
            }
            .presentationDetents([.medium, .large])
        }

        private func row(_ item: Int, @ViewBuilder label: () -> some View) -> some View {
            Button {
                finder.showsOutline = false
                finder.go(to: item)
            } label: {
                label().foregroundStyle(Theme.ink)
            }
        }
    }
#endif
