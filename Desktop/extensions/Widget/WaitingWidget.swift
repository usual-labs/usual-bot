import SwiftUI
import WidgetKit

/// Which Bots wait on you and which are working, as the app last wrote it. The app has it drawn
/// again when that changes (`reloadWidgets` in Desktop/helper); it also looks by itself now and
/// then, in case macOS doesn't take that from the helper.
@main struct WaitingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Waiting", provider: WaitingProvider()) { entry in
            WaitingView(entry: entry).containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Waiting on you")
        .description("Which Bots wait on you, and which are working.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct WaitingEntry: TimelineEntry {
    let date: Date
    let glance: Glance?
}

struct WaitingProvider: TimelineProvider {
    func placeholder(in context: Context) -> WaitingEntry { WaitingEntry(date: .now, glance: .example) }

    func getSnapshot(in context: Context, completion: @escaping (WaitingEntry) -> Void) {
        completion(WaitingEntry(date: .now, glance: Glance.read() ?? (context.isPreview ? .example : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WaitingEntry>) -> Void) {
        let entry = WaitingEntry(date: .now, glance: Glance.read())
        completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(15 * 60))))
    }
}

extension Glance {
    /// For the widget gallery: nobody's Bots.
    static var example: Glance {
        Glance(
            signedIn: true, online: true,
            waiting: [Row(path: "/", name: "Hermes", title: String(localized: "Wants to run a command"))],
            working: [Row(path: "/", name: "Helper", title: String(localized: "Working"))],
            at: Date.now.timeIntervalSince1970)
    }
}

struct WaitingView: View {
    let entry: WaitingEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let glance = entry.glance, glance.signedIn {
                Text(glance.waiting.isEmpty ? "Nothing waiting" : "Waiting on you")
                    .font(.headline)
                ForEach(rows(of: glance), id: \.self) { row in
                    if family != .systemSmall, let url = row.url {
                        // A small widget opens one place only.
                        Link(destination: url) { line(row, waits: glance.waiting.contains(row)) }
                    } else {
                        line(row, waits: glance.waiting.contains(row))
                    }
                }
                Spacer(minLength: 0)
                Text("Updated \(Date(timeIntervalSince1970: glance.at), style: .time)")
                    .font(.caption2).foregroundStyle(.secondary)
            } else {
                Text("Open Usual Bot Desktop to see your Bots here.")
                    .font(.callout).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(entry.glance?.waiting.first?.url ?? URL(string: "usualbotdesktop://open/"))
    }

    private func rows(of glance: Glance) -> [Glance.Row] {
        Array((glance.waiting + glance.working).prefix(3))
    }

    private func line(_ row: Glance.Row, waits: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Circle().fill(waits ? Color.orange : Color.green).frame(width: 7, height: 7)
                .accessibilityLabel(waits ? Text("Waits on you") : Text("Working"))
            Text(row.name).font(.callout.weight(.medium)).lineLimit(1)
            if family != .systemSmall {
                Text(row.title).font(.callout).foregroundStyle(.secondary).lineLimit(1)
            }
        }
    }
}
