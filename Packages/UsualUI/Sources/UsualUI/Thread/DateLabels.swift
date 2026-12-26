import Foundation
import HermesKit
import SwiftUI

/// The dates between messages, as in Grok and Messages: one above the first message, and again
/// after a new day starts or an hour passes without a word.
enum DateLabels {
    static let quietGap: TimeInterval = 3600

    /// The label to show above each item that gets one, by item ID. Items with no date are passed
    /// over, so an old cache without dates shows none.
    static func labels(
        for items: [TranscriptItem], now: Date = .now, calendar: Calendar = .current
    ) -> [Int: String] {
        var labels: [Int: String] = [:]
        var previous: Date?
        for item in items {
            guard let date = item.date else { continue }
            if let previous, calendar.isDate(previous, inSameDayAs: date), date.timeIntervalSince(previous) < quietGap {
                // Same conversation, still going.
            } else {
                labels[item.id] = text(for: date, now: now, calendar: calendar)
            }
            previous = date
        }
        return labels
    }

    /// "Today 12:27 PM", "Yesterday 9:05 AM", and anything older than yesterday by its date:
    /// "Fri, Dec 18, 6:51 PM", with the year once it isn't this year's. The day and the time are
    /// each the system's format, so the locale and the 24-hour setting apply; joined here, as the
    /// system's own joined form says "Dec 18 at 6:51 PM".
    static func text(
        for date: Date, now: Date = .now, calendar: Calendar = .current, locale: Locale = .autoupdatingCurrent
    ) -> String {
        let style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
        let time = date.formatted(style.hour().minute())
        if calendar.isDate(date, inSameDayAs: now) { return String(localized: "Today \(time)") }
        if calendar.isDateInYesterday(date, relativeTo: now) { return String(localized: "Yesterday \(time)") }
        var day = style.weekday(.abbreviated).month(.abbreviated).day()
        if !calendar.isDate(date, equalTo: now, toGranularity: .year) { day = day.year() }
        return String(localized: "\(date.formatted(day)), \(time)", comment: "A date line: the day, then the time")
    }

    /// The time alone, for a message you point at.
    static func time(of date: Date) -> String {
        date.formatted(.dateTime.hour().minute())
    }
}

extension Calendar {
    fileprivate func isDateInYesterday(_ date: Date, relativeTo now: Date) -> Bool {
        guard let yesterday = self.date(byAdding: .day, value: -1, to: now) else { return false }
        return isDate(date, inSameDayAs: yesterday)
    }
}

/// A date between messages.
struct DateLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .scaledFont(size: 12)
            .foregroundStyle(Theme.secondaryInk)
            .frame(maxWidth: .infinity)
            .padding(.top, 8)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The NEW line above the first reply you hadn't read when you opened the chat or room.
struct NewMessagesLine: View {
    @Environment(\.newLineReport) private var report

    var body: some View {
        HStack(spacing: 12) {
            rule
            Text("New")
                .textCase(.uppercase)
                .scaledFont(size: 12, weight: .semibold)
                .tracking(0.6)
                .foregroundStyle(Theme.newLine)
            rule
        }
        .padding(.top, 8)
        .background {
            // Measured afresh for each load that leaves a line, even where it was before.
            if let report {
                Color.clear
                    .id(report.generation)
                    .onGeometryChange(for: CGFloat.self) {
                        $0.frame(in: .named(FoldReveal.space)).minY
                    } action: {
                        report.laidOut($0)
                    }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("New messages"))
        .accessibilityAddTraits(.isHeader)
    }

    private var rule: some View {
        Rectangle().fill(Theme.newLine.opacity(0.6)).frame(height: 1)
    }
}

/// iPhone: where the NEW line says it was laid out, in the conversation's content
/// (`FoldReveal.space`), for the chat to open at it (`ConversationScrollState.phoneOpening`).
/// `generation` is the chat's `lineLoads`, so each load that leaves a line measures it again.
/// Equal by it alone: a new closure on every scroll update would draw the line again each time.
struct NewLineReport: Equatable {
    var generation: Int
    var laidOut: (CGFloat) -> Void

    static func == (a: Self, b: Self) -> Bool { a.generation == b.generation }
}

extension EnvironmentValues {
    /// `nil` outside an iPhone conversation.
    @Entry var newLineReport: NewLineReport? = nil
}

#if os(iOS)
    /// iPhone: the row held after Load earlier messages, and where to say it was laid out.
    struct EarlierHold {
        var row: Int?
        var laidOut: (CGFloat) -> Void
    }

    extension EnvironmentValues {
        @Entry var earlierHold: EarlierHold? = nil
    }

    /// Reports the held row's top in the conversation's content (`FoldReveal.space`).
    struct EarlierHoldReport: ViewModifier {
        let row: Int
        @Environment(\.earlierHold) private var hold

        func body(content: Content) -> some View {
            content.background {
                if hold?.row == row {
                    Color.clear
                        .onGeometryChange(for: CGFloat.self) {
                            $0.frame(in: .named(FoldReveal.space)).minY
                        } action: {
                            hold?.laidOut($0)
                        }
                }
            }
        }
    }
#endif
