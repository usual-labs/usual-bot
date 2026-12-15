import HermesKit
import SwiftUI
import WidgetKit

/// "Waiting on you": which Bots and rooms wait on you, then which are working, as the app last
/// saw them. Tapping a row opens its chat. The app reloads it when that changes; it never
/// refreshes on its own, so it says when it was updated.
struct GlanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Glance", provider: GlanceProvider()) { entry in
            GlanceView(entry: entry)
                .containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Waiting on you")
        .description("Which Bots wait on you, and which are working.")
        .supportedFamilies(Self.families)
    }

    private static var families: [WidgetFamily] {
        #if os(iOS)
            [.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline]
        #else
            [.systemSmall, .systemMedium, .systemLarge]
        #endif
    }
}

struct GlanceEntry: TimelineEntry {
    let date: Date
    /// `nil` before the app has written one, or in a build without the App Group.
    let glance: Glance?
}

struct GlanceProvider: TimelineProvider {
    func placeholder(in context: Context) -> GlanceEntry {
        GlanceEntry(date: .now, glance: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (GlanceEntry) -> Void) {
        // The gallery shows what it would look like when there's nothing real to show.
        let glance = GlanceStore.appGroup()?.read()
        completion(GlanceEntry(date: .now, glance: context.isPreview ? (glance ?? .placeholder) : glance))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<GlanceEntry>) -> Void) {
        // Only the app knows when this changes, and it reloads the timeline then.
        let entry = GlanceEntry(date: .now, glance: GlanceStore.appGroup()?.read())
        completion(Timeline(entries: [entry], policy: .never))
    }
}

extension Glance {
    /// For the widget gallery and while loading: shapes, not anyone's Bots.
    static var placeholder: Glance {
        Glance(
            isSignedIn: true, isOnline: true,
            waiting: [
                Chat(
                    id: "hermes", name: "Hermes", tint: "#6E7BFF", isRoom: false,
                    status: String(localized: "Hermes wants to run a command"), count: 1)
            ],
            working: [
                Chat(
                    id: "helper", name: "Helper", tint: "#1FA971", isRoom: false,
                    status: String(localized: "Helper is working"))
            ])
    }
}

struct GlanceView: View {
    let entry: GlanceEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        switch family {
        #if os(iOS)
            case .accessoryCircular: circular
            case .accessoryRectangular: rectangular
            case .accessoryInline: inline
        #endif
        case .systemSmall: small
        default: list
        }
    }

    private var glance: Glance? { entry.glance }
    private var waiting: [Glance.Chat] { glance?.waiting ?? [] }
    private var working: [Glance.Chat] { glance?.working ?? [] }
    private var count: Int { glance?.waitingCount ?? 0 }

    /// Why there's nothing to list, when that's so.
    private var unavailable: Text? {
        guard let glance else { return Text("Open Usual Bot to see who's waiting on you.") }
        guard glance.isSignedIn else { return Text("Sign in to Usual Bot to see your Bots here.") }
        return nil
    }

    // MARK: - Home Screen and desktop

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
                (count > 0 ? Text("Waiting on you") : Text("Nothing waiting"))
                    .font(.footnote.weight(.medium))
                if let first = waiting.first {
                    Text(first.name).font(.caption).foregroundStyle(.secondary).lineLimit(1).privacySensitive()
                } else if !working.isEmpty {
                    Text("\(working.count) working").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .widgetURL(glance?.openLink)
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Label("Waiting on you", systemImage: "hand.raised.fill")
                    .font(.headline)
                    .foregroundStyle(count > 0 ? Color.orange : Color.primary)
                Spacer(minLength: 4)
                if count > 0 {
                    Text(count, format: .number).font(.headline).foregroundStyle(Color.orange)
                }
            }
            if let unavailable {
                unavailable.font(.subheadline).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            } else {
                if waiting.isEmpty {
                    Text("Nothing is waiting on you.").font(.subheadline).foregroundStyle(.secondary)
                }
                ForEach(waiting.prefix(rowLimit)) { chat in row(chat, needsYou: true) }
                ForEach(working.prefix(max(0, rowLimit - waiting.count))) { chat in row(chat, needsYou: false) }
                Spacer(minLength: 0)
                updated
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var rowLimit: Int { family == .systemLarge ? 7 : 2 }

    private func row(_ chat: Glance.Chat, needsYou: Bool) -> some View {
        Link(destination: Glance.link(to: chat.id) ?? URL(string: "usualbot://")!) {
            HStack(spacing: 10) {
                ChatDot(id: chat.id, name: chat.name, tint: chat.tint, isRoom: chat.isRoom)
                VStack(alignment: .leading, spacing: 0) {
                    Text(chat.status).font(.subheadline).lineLimit(1).privacySensitive()
                    if chat.count > 1 {
                        Text("\(chat.count - 1) more").font(.caption).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 4)
                Circle()
                    .fill(needsYou ? Color.orange : Color.green)
                    .frame(width: 8, height: 8)
                    .accessibilityHidden(true)
            }
        }
        .accessibilityLabel(Text(chat.status))
    }

    /// When the app last wrote it, and whether it was connected then.
    private var updated: some View {
        Group {
            if let glance {
                if glance.isOnline {
                    Text("Updated \(glance.updated, style: .time)")
                } else {
                    Text("Offline · updated \(glance.updated, style: .time)")
                }
            }
        }
        .font(.caption2)
        .foregroundStyle(.secondary)
    }

    // MARK: - Lock Screen

    #if os(iOS)
        private var circular: some View {
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: count > 0 ? "hand.raised.fill" : "checkmark")
                        .font(.system(size: 13, weight: .semibold))
                    if unavailable == nil {
                        Text(count, format: .number).font(.system(.title3, design: .rounded).weight(.semibold))
                    }
                }
            }
            .widgetAccentable()
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Waiting on you"))
            .accessibilityValue(Text("\(count) waiting"))
            .widgetURL(glance?.openLink)
        }

        private var rectangular: some View {
            VStack(alignment: .leading, spacing: 1) {
                if let unavailable {
                    unavailable.font(.caption)
                } else {
                    Group {
                        if count > 0 {
                            Label("\(count) waiting on you", systemImage: "hand.raised.fill")
                        } else {
                            Label("Nothing waiting", systemImage: "checkmark")
                        }
                    }
                    .font(.headline)
                    .widgetAccentable()
                    ForEach((waiting + working).prefix(2)) { chat in
                        Text(chat.status).font(.caption).lineLimit(1).privacySensitive()
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .widgetURL(glance?.openLink)
        }

        private var inline: some View {
            Group {
                if unavailable != nil {
                    Label("Usual Bot", systemImage: "bubble.left.and.bubble.right")
                } else if count > 0 {
                    Label("\(count) waiting on you", systemImage: "hand.raised.fill")
                } else if !working.isEmpty {
                    Label("\(working.count) working", systemImage: "ellipsis.bubble")
                } else {
                    Label("Nothing waiting", systemImage: "checkmark")
                }
            }
            .widgetURL(glance?.openLink)
        }
    #endif
}
