import HermesKit
import SwiftUI

/// The line under a chat's name (`NamePill`), on the Mac's bar and in iPhone's pill. One line
/// fits, so the first that applies shows, in this order:
/// 1. the link's state ("Connecting…", "No network"), since a reply offline or reconnecting isn't
///    moving;
/// 2. a running reply, "Working" or "Typing" (`WorkingRow.words`), which is what is happening now
///    and has Stop in the box;
/// 3. in the Simple view, the commands the Bot left running, which Stop doesn't touch;
/// 4. at rest (`nil`): "Online" for a Bot; a room says how many Bots it has on the Mac and nothing
///    on iPhone (`NamePill.idleWords`).
///
/// The Simple view had a bar above the message box for the background work, which took room for
/// something you can rarely act on; Stop is on the Bot's profile (`RunningSection`), which the
/// name opens. The Advanced view keeps its bar, so its name says nothing more.
enum NameLine: Equatable {
    case link(LinkNote)
    /// A reply running: "Typing" or "Working" (`WorkingRow.words`), and since when.
    case reply(String, since: Date?)
    /// Commands the Bot left running, the oldest since `since`.
    case working(since: Date)

    static func choose(
        link: LinkNote?, reply: WorkingRow.Words? = nil, workingSince: Date?, advanced: Bool
    ) -> NameLine? {
        if let link { return .link(link) }
        if let reply { return .reply(reply.text, since: reply.since) }
        if let workingSince, !advanced { return .working(since: workingSince) }
        return nil
    }

    /// "Running in background · 4m", the time as a running reply writes it (`ReplyTimeWords`), or
    /// no time in its first minute or with no room for it. Not "Working", which is a running
    /// reply's: this is commands the Bot left running after it answered (the owner's words,
    /// December 2026).
    static func workingText(seconds: TimeInterval, withTime: Bool = true) -> String {
        let words = String(localized: "Running in background")
        guard withTime, let time = ReplyTimeWords.elapsed(seconds) else { return words }
        return words + " · " + time
    }

    /// What the line tries, in order, keeping the first that fits whole; the last one is cut at its
    /// tail. iPhone's pill falls back to "In background" rather than show "Running in…" (the
    /// owner's call, December 2026); the Mac's bar has the room for the full words.
    static func workingOptions(seconds: TimeInterval, short: Bool) -> [String] {
        let time = ReplyTimeWords.elapsed(seconds)
        let words = [String(localized: "Running in background")] + (short ? [String(localized: "In background")] : [])
        return words.flatMap { phrase in [time.map { phrase + " · " + $0 }, phrase].compactMap(\.self) }
    }

    /// What VoiceOver reads after the name, in words.
    static func workingSpoken(seconds: TimeInterval) -> String {
        guard seconds >= 60 else { return String(localized: "Running in the background") }
        let time = Duration.seconds(seconds).formatted(.units(allowed: [.hours, .minutes], width: .wide))
        return String(localized: "Running in the background, \(time)")
    }
}

/// What starts every line under a chat's name, in one slot as wide as the link's spinner, so the
/// words start at the same place in every state and never move sideways as a reply starts or
/// ends: a still dot for Online and Typing, a pulsing one for Working, the spinner while the link
/// comes back, and nothing for No network or a room's Bots.
struct StatusMark: View {
    enum Kind: Equatable { case dot, pulse, spinner, none }

    let kind: Kind

    static let width: CGFloat = 10
    static let spacing: CGFloat = 4
    static let dot: CGFloat = 6

    var body: some View {
        Group {
            switch kind {
            case .dot, .pulse:
                Circle()
                    .fill(Theme.online)
                    .zoomedFrame(width: Self.dot, height: Self.dot)
                    // Still with Reduce Motion, and while the chat isn't shown.
                    .background { if kind == .pulse { WorkingPulse(color: Theme.online) } }
            case .spinner:
                ProgressView()
                    .controlSize(.small)
                    .scaleEffect(0.6)
            case .none:
                Color.clear
            }
        }
        .zoomedFrame(width: Self.width, height: Self.width)
        .accessibilityHidden(true)
    }
}

/// A mark and words, the words where every state's start (`testFrame("statusWords")`).
struct StatusLine<Words: View>: View {
    let mark: StatusMark.Kind
    @ViewBuilder let words: Words

    var body: some View {
        HStack(spacing: StatusMark.spacing) {
            StatusMark(kind: mark)
            words.testFrame("statusWords")
        }
        .testFrame("statusLine")
    }
}

/// `NameLine.working` as the name shows it: with the time, which changes on the minute as a
/// running reply's does. Short of room the time goes first, then the words are cut at their end.
/// VoiceOver hears the time.
struct WorkingNameLine: View {
    let since: Date
    let size: CGFloat
    /// iPhone's pill: "In background" where "Running in background" won't fit.
    var short = false
    @Environment(\.motionPaused) private var motionPaused

    var body: some View {
        StatusLine(mark: .pulse) {
            if motionPaused {
                fitting(seconds: Date.now.timeIntervalSince(since))
            } else {
                TimelineView(ElapsedMinutes(since: since)) { context in
                    fitting(seconds: context.date.timeIntervalSince(since))
                }
            }
        }
    }

    private func fitting(seconds: TimeInterval) -> some View {
        // The time goes first: the name never pushes the toolbar's buttons.
        let options = NameLine.workingOptions(seconds: seconds, short: short)
        return ViewThatFits(in: .horizontal) {
            ForEach(Array(options.enumerated()), id: \.offset) { index, text in
                if index < options.count - 1 {
                    line(text).fixedSize().testFrame(text.contains(" · ") ? "statusTime" : "statusWhole")
                } else {
                    line(text)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(NameLine.workingSpoken(seconds: seconds)))
    }

    private func line(_ text: String) -> some View {
        Text(verbatim: text)
            .scaledFont(size: size)
            .foregroundStyle(Theme.secondaryInk)
            .monospacedDigit()
            .lineLimit(1)
            .truncationMode(.tail)
    }
}

/// `NameLine.reply`: the dot and "Working · 2m". Where it doesn't fit the time goes first, then
/// the words are cut at their end. It takes the place of the line at rest, so the name above it
/// doesn't move.
struct ReplyNameLine: View {
    let words: String
    let since: Date?
    let size: CGFloat
    @Environment(\.motionPaused) private var motionPaused

    static func pulses(_ words: String) -> Bool { words != WorkingRow.typing }

    var body: some View {
        StatusLine(mark: Self.pulses(words) ? .pulse : .dot) {
            if let since, !motionPaused {
                TimelineView(ElapsedMinutes(since: since)) { context in
                    fitting(seconds: context.date.timeIntervalSince(since))
                }
            } else {
                fitting(seconds: since.map { Date.now.timeIntervalSince($0) })
            }
        }
        .testFrame("replyStatus")
    }

    private func fitting(seconds: TimeInterval?) -> some View {
        let time = seconds.flatMap(ReplyTimeWords.elapsed)
        return ViewThatFits(in: .horizontal) {
            if let time { line(words + " · " + time).fixedSize().testFrame("statusTime") }
            line(words)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            Text(
                verbatim: ([words] + [seconds.flatMap(ReplyTimeWords.spokenElapsed)].compactMap(\.self))
                    .joined(separator: ", ")))
    }

    private func line(_ text: String) -> some View {
        Text(verbatim: text)
            .scaledFont(size: size)
            .foregroundStyle(Theme.secondaryInk)
            .monospacedDigit()
            .lineLimit(1)
            .truncationMode(.tail)
    }
}

/// The line at rest: "Online" beside a still dot, or a room's Bots.
struct IdleNameLine: View {
    let words: String
    let mark: StatusMark.Kind
    let size: CGFloat

    var body: some View {
        StatusLine(mark: mark) {
            Text(words)
                .scaledFont(size: size)
                .foregroundStyle(Theme.secondaryInk)
                .lineLimit(1)
        }
    }
}
