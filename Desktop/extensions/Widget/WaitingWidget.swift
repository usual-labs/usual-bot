import SwiftUI
import WidgetKit

/// "Waiting on you", the Mac app's widget (Widgets/GlanceWidget.swift): which Bots and rooms wait on
/// you, then which are working, as the app last wrote it. The app has it drawn again when that
/// changes (`reloadWidgets` in Desktop/helper); it also looks by itself now and then, in case macOS
/// doesn't take that from the helper.
@main struct WaitingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Waiting", provider: WaitingProvider()) { entry in
            WaitingView(entry: entry).containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Waiting on you")
        .description("Which Bots wait on you, and which are working.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct WaitingEntry: TimelineEntry {
    let date: Date
    /// `nil` before the app has written one, or in a build without the shared folder.
    let glance: Glance?
    let chats: [String: Roster.Chat]

    init(glance: Glance?) {
        date = .now
        self.glance = glance
        chats = Dictionary((Roster.read()?.chats ?? []).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }
}

struct WaitingProvider: TimelineProvider {
    func placeholder(in context: Context) -> WaitingEntry { WaitingEntry(glance: .example) }

    func getSnapshot(in context: Context, completion: @escaping (WaitingEntry) -> Void) {
        completion(WaitingEntry(glance: Glance.read() ?? (context.isPreview ? .example : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WaitingEntry>) -> Void) {
        completion(
            Timeline(entries: [WaitingEntry(glance: Glance.read())], policy: .after(.now.addingTimeInterval(15 * 60))))
    }
}

struct WaitingView: View {
    let entry: WaitingEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if family == .systemSmall { small } else { list }
    }

    private var waiting: [Glance.Row] { entry.glance?.waiting ?? [] }
    private var working: [Glance.Row] { entry.glance?.working ?? [] }
    private var count: Int { entry.glance?.waitingCount ?? 0 }

    /// Why there's nothing to list, when that's so.
    private var unavailable: Text? {
        guard let glance = entry.glance else { return Text("Open Usual Bot Desktop to see who’s waiting on you.") }
        return glance.signedIn ? nil : Text("Sign in to Usual Bot Desktop to see your Bots here.")
    }

    private var small: some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: count > 0 ? "hand.raised.fill" : "checkmark.circle")
                .font(.title3)
                .foregroundStyle(count > 0 ? Color.orange : Color.secondary)
            Spacer(minLength: 0)
            if let unavailable {
                unavailable.font(.footnote).foregroundStyle(.secondary)
            } else {
                Text(count, format: .number)
                    .font(.system(size: 40, weight: .semibold, design: .rounded))
                    .contentTransition(.numericText())
                (count > 0 ? Text("Waiting on you") : Text("Nothing waiting")).font(.footnote.weight(.medium))
                if let first = waiting.first {
                    Text(first.name).font(.caption).foregroundStyle(.secondary).lineLimit(1).privacySensitive()
                } else if !working.isEmpty {
                    Text("\(working.count) working").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        // Too small for rows, it opens the whole list while anything waits.
        .widgetURL(URL(string: count > 0 ? "usualbotdesktop://waiting" : "usualbotdesktop://open/"))
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Label("Waiting on you", systemImage: "hand.raised.fill")
                    .font(.headline)
                    .foregroundStyle(count > 0 ? Color.orange : Color.primary)
                Spacer(minLength: 4)
                if count > 0 { Text(count, format: .number).font(.headline).foregroundStyle(Color.orange) }
            }
            if let unavailable {
                unavailable.font(.subheadline).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            } else {
                if waiting.isEmpty {
                    Text("Nothing is waiting on you.").font(.subheadline).foregroundStyle(.secondary)
                }
                ForEach(waiting.prefix(rowLimit), id: \.self) { row($0, needsYou: true) }
                ForEach(working.prefix(max(0, rowLimit - waiting.count)), id: \.self) { row($0, needsYou: false) }
                Spacer(minLength: 0)
                updated
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var rowLimit: Int { family == .systemLarge ? 7 : 2 }

    private func row(_ row: Glance.Row, needsYou: Bool) -> some View {
        Link(destination: row.url ?? URL(string: "usualbotdesktop://open/")!) {
            HStack(spacing: 10) {
                ChatPicture(
                    entry.chats[row.chat]
                        ?? Roster.Chat(id: row.chat, name: row.name, isRoom: row.path.contains("/r/"), tint: ""))
                VStack(alignment: .leading, spacing: 0) {
                    Text(row.title).font(.subheadline).lineLimit(1).privacySensitive()
                    if row.count > 1 {
                        Text("\(row.count - 1) more").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 4)
                Circle().fill(needsYou ? Color.orange : Color.green).frame(width: 8, height: 8)
                    .accessibilityHidden(true)
            }
        }
        .accessibilityLabel(Text(row.title))
    }

    /// When the app last wrote it, and whether it was connected then.
    private var updated: some View {
        Group {
            if let glance = entry.glance {
                if glance.online {
                    Text("Updated \(glance.updated, style: .time)")
                } else {
                    Text("Offline · updated \(glance.updated, style: .time)")
                }
            }
        }
        .font(.caption2)
        .foregroundStyle(.secondary)
    }
}
