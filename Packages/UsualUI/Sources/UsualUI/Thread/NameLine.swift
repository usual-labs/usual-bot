import HermesKit
import SwiftUI

/// The line under a chat's name (`NamePill`): the link's state, that the Bot is paused, or, in the
/// Simple view, that it works in the background. One line fits, so the first that applies shows.
/// The Simple view had a bar above the message box for the background work, which took room for
/// something you can rarely act on; Stop is on the Bot's profile (`RunningSection`), which the
/// name opens. The Advanced view keeps its bar, so its name says nothing more.
///
/// Mac chat: while a reply runs, what it is doing (`reply`). Which wins: the link's state, since a
/// reply offline or reconnecting isn't moving; then Paused; then the reply, which is what is
/// happening now and has Stop in the box; then the background work, which Stop doesn't touch. At
/// rest the Mac's line says Online, or a room's Bots (`NamePill.idleWords`).
enum NameLine: Equatable {
    case link(LinkNote)
    case paused
    /// A reply running: "Typing" or "Working" (`WorkingRow.words`), and since when.
    case reply(String, since: Date?)
    /// Commands the Bot left running, the oldest since `since`.
    case working(since: Date)

    static func choose(
        link: LinkNote?, paused: Bool, reply: WorkingRow.Words? = nil, workingSince: Date?, advanced: Bool
    ) -> NameLine? {
        if let link { return .link(link) }
        if paused { return .paused }
        if let reply { return .reply(reply.text, since: reply.since) }
        if let workingSince, !advanced { return .working(since: workingSince) }
        return nil
    }

    /// Mac: "Working · 4 min", or "Working" in its first minute or with no room for the time.
    /// iPhone: always "Working": with the time the name leaves too little room beside the bar's
    /// buttons.
    static func workingText(seconds: TimeInterval, onPhone: Bool, withTime: Bool = true) -> String {
        let working = String(localized: "Working")
        guard !onPhone, withTime, seconds >= 60 else { return working }
        return working + " · " + RunTime.text(seconds)
    }

    /// What VoiceOver reads after the name, in words.
    static func workingSpoken(seconds: TimeInterval) -> String {
        guard seconds >= 60 else { return String(localized: "Working in the background") }
        let time = Duration.seconds(seconds).formatted(.units(allowed: [.hours, .minutes], width: .wide))
        return String(localized: "Working in the background, \(time)")
    }
}

/// `NameLine.working` as the name shows it: on the Mac with the time, kept current as the
/// processes bar's is, and dropped when the window leaves no room for it. VoiceOver hears the time
/// on both.
struct WorkingNameLine: View {
    let since: Date
    let size: CGFloat

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let seconds = context.date.timeIntervalSince(since)
            // The time goes first: the name never pushes the toolbar's buttons.
            ViewThatFits(in: .horizontal) {
                line(seconds: seconds, withTime: true)
                line(seconds: seconds, withTime: false)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text(NameLine.workingSpoken(seconds: seconds)))
        }
    }

    private func line(seconds: TimeInterval, withTime: Bool) -> some View {
        Text(NameLine.workingText(seconds: seconds, onPhone: ComposerBar.onPhone, withTime: withTime))
            .scaledFont(size: size)
            .foregroundStyle(Theme.secondaryInk)
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize()
    }
}

#if os(macOS)
    /// `NameLine.reply`: a dot and "Working · 2m", cut at its end where the bar runs
    /// out. It takes the place of the line at rest, so the name above it doesn't move.
    struct ReplyNameLine: View {
        let words: String
        let since: Date?
        let size: CGFloat
        @Environment(\.motionPaused) private var motionPaused

        static let dot: CGFloat = 6

        static func pulses(_ words: String) -> Bool { words != WorkingRow.typing }

        var body: some View {
            HStack(spacing: 5) {
                Circle()
                    .fill(Theme.online)
                    .frame(width: Self.dot, height: Self.dot)
                    // Pulses while the Bot works, still while its words come in (and with Reduce Motion).
                    .background { if Self.pulses(words) { WorkingPulse(color: Theme.online) } }
                    .accessibilityHidden(true)
                if let since, !motionPaused {
                    TimelineView(ElapsedMinutes(since: since)) { context in
                        line(seconds: context.date.timeIntervalSince(since))
                    }
                } else {
                    line(seconds: since.map { Date.now.timeIntervalSince($0) })
                }
            }
            .testFrame("replyStatus")
        }

        private func line(seconds: TimeInterval?) -> some View {
            let time = seconds.flatMap(ReplyTimeWords.elapsed)
            return Text(verbatim: words + (time.map { " · " + $0 } ?? ""))
                .scaledFont(size: size)
                .foregroundStyle(Theme.secondaryInk)
                .monospacedDigit()
                .lineLimit(1)
                .truncationMode(.tail)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    Text(
                        verbatim: ([words] + [seconds.flatMap(ReplyTimeWords.spokenElapsed)].compactMap(\.self))
                            .joined(separator: ", ")))
        }
    }
#endif
