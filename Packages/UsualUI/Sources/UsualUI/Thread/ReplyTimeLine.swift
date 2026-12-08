import Foundation
import HermesKit
import SwiftUI

/// Words for how long a reply took: "6 steps · 46s", and "6 steps, 46 seconds" for VoiceOver, in
/// the user's language.
enum ReplyTimeWords {
    /// A time as the chat shows it: "46s", "1m 20s".
    static func shown(_ seconds: TimeInterval) -> String {
        format(seconds, width: .narrow)
    }

    /// A time as VoiceOver reads it: "46 seconds", "1 minute, 20 seconds".
    static func spoken(_ seconds: TimeInterval) -> String {
        format(seconds, width: .wide)
    }

    static func steps(_ count: Int) -> String {
        String(AttributedString(localized: "^[\(count) step](inflect: true)").characters)
    }

    /// The folded line: the tool calls, then the whole reply's time. Steps are tool calls, as in
    /// the tool lines and Bot-to-Bot talk; thinking shows only once it's opened.
    static func line(_ time: ReplyTime) -> String {
        let total = shown(time.seconds)
        let calls = toolCalls(in: time)
        return calls == 0 ? total : "\(steps(calls)) · \(total)"
    }

    static func spokenLine(_ time: ReplyTime) -> String {
        let total = spoken(time.seconds)
        let calls = toolCalls(in: time)
        return calls == 0 ? total : "\(steps(calls)), \(total)"
    }

    static func toolCalls(in time: ReplyTime) -> Int {
        time.steps.count(where: { if case .tool = $0.kind { true } else { false } })
    }

    /// A step's time, when it's long enough to matter.
    static func step(_ step: ReplyTime.Step) -> String? {
        guard let seconds = step.seconds, seconds >= ReplyTime.shortestStep else { return nil }
        return shown(seconds)
    }

    private static func format(_ seconds: TimeInterval, width: Duration.UnitsFormatStyle.UnitWidth)
        -> String
    {
        Duration.seconds(Int(max(seconds, 0).rounded(.down)))
            .formatted(.units(allowed: [.hours, .minutes, .seconds], width: width, maximumUnitCount: 2))
    }
}

/// Under a finished reply: how many steps it took and how long, folded. Opened, each step with
/// its own time.
struct ReplyTimeLine: View, Equatable {
    let time: ReplyTime

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.time == rhs.time }

    var body: some View {
        FoldedRow(symbol: "clock", opens: !time.steps.isEmpty) {
            Text(ReplyTimeWords.line(time))
                .lineLimit(1)
                .accessibilityLabel(ReplyTimeWords.spokenLine(time))
        } rows: {
            ForEach(time.steps) { step in
                ReplyStepRow(step: step)
            }
        }
    }
}

private struct ReplyStepRow: View {
    let step: ReplyTime.Step

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(verb)
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
                .zoomedFrame(width: 52, alignment: .leading)
            Text(subject)
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            if step.failed {
                Text("failed").foregroundStyle(Theme.danger)
            } else if let time = ReplyTimeWords.step(step) {
                Text(time)
                    .foregroundStyle(Theme.secondaryInk)
                    .monospacedDigit()
                    .lineLimit(1)
                    .accessibilityLabel(step.seconds.map(ReplyTimeWords.spoken) ?? time)
            }
        }
        .scaledFont(size: 12.5, design: .monospaced)
        .accessibilityElement(children: .combine)
    }

    private var verb: String {
        switch step.kind {
        case .tool(let name, _): ActivitySummary.verb(for: name)
        case .thinking: String(localized: "think")
        }
    }

    private var subject: String {
        switch step.kind {
        case .tool(let name, let context): context.isEmpty ? name : context
        case .thinking: String(localized: "Thinking")
        }
    }
}

/// How long the running reply has gone, after the working words: "· 12s". It moves on every
/// few seconds, not every second, and stands still where nobody can see it.
struct ReplyElapsed: View {
    let since: Date
    @Environment(\.motionPaused) private var motionPaused
    @Environment(\.conversationSight) private var sight

    var body: some View {
        if motionPaused || !sight.isShown {
            label(at: .now)
        } else {
            TimelineView(.periodic(from: since, by: Self.pace)) { context in
                label(at: context.date)
            }
        }
    }

    /// Seconds between updates. Only this text redraws, not the conversation.
    static let pace: TimeInterval = 5

    @ViewBuilder private func label(at date: Date) -> some View {
        let seconds = date.timeIntervalSince(since)
        // The first few seconds go unsaid: a time starting at 0 reads as a stalled clock.
        if seconds >= Self.pace {
            Text(verbatim: "· " + ReplyTimeWords.shown(seconds))
                .scaledFont(size: 13)
                .foregroundStyle(Theme.secondaryInk)
                .monospacedDigit()
                .lineLimit(1)
                .fixedSize()
                .accessibilityLabel(ReplyTimeWords.spoken(seconds))
        }
    }
}
