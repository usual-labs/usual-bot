import HermesKit
import SwiftUI

/// One past run in a routine's Runs: how it went in a sentence, when, how long it took. A run that
/// went wrong is red, with its sign, so it stands out in a long list. Opens its transcript.
struct RunRow: View {
    let run: RoutineRun
    let open: () -> Void
    /// iPhone: every run's symbol, and the next run's clock (`NextRunRow`), in one column, so their
    /// words start at one x. The symbols differ in width.
    @ScaledMetric(relativeTo: .body) private var symbolWidth: CGFloat = 18

    var body: some View {
        Button(action: open) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: RoutineDescriptions.symbol(run.status))
                    .scaledFont(size: 13, weight: .semibold)
                    .foregroundStyle(RoutineDescriptions.wentWrong(run.status) ? Theme.danger : Theme.secondaryInk)
                    #if os(iOS)
                        .frame(width: symbolWidth)
                    #endif
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(RoutineDescriptions.outcome(run))
                        .scaledFont(size: 14, weight: RoutineDescriptions.wentWrong(run.status) ? .medium : .regular)
                        .foregroundStyle(RoutineDescriptions.wentWrong(run.status) ? Theme.danger : Theme.ink)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(RoutineDescriptions.when(run))
                        .scaledFont(size: 12.5)
                        .foregroundStyle(Theme.secondaryInk)
                    if let preview = run.preview, run.status != .failed {
                        Text(RoutineDescriptions.inline(preview))
                            .scaledFont(size: 12.5)
                            .foregroundStyle(Theme.secondaryInk)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .scaledFont(size: 11, weight: .semibold)
                    .foregroundStyle(Theme.secondaryInk)
                    .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        // A row that opens the run, as a list's navigation row: no button chrome.
        .buttonStyle(.clickable)
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text(run.isScriptOnly ? "Shows what it printed" : "Opens what was said in this run"))
    }
}

/// When it runs next, above the runs. On iPhone its clock sits in the runs' symbol column; the
/// form's own label put the words further right.
struct NextRunRow: View {
    let text: String
    @ScaledMetric(relativeTo: .body) private var symbolWidth: CGFloat = 18

    var body: some View {
        #if os(iOS)
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: "clock")
                    .scaledFont(size: 13, weight: .semibold)
                    .frame(width: symbolWidth)
                    .accessibilityHidden(true)
                Text(text).scaledFont(size: 13.5)
            }
            .foregroundStyle(Theme.secondaryInk)
        #else
            Label(text, systemImage: "clock")
                .scaledFont(size: 13.5)
                .foregroundStyle(Theme.secondaryInk)
        #endif
    }
}

/// Routine facts in words, shared by the detail, the editor, the runs and the Routines view.
enum RoutineDescriptions {
    static func results(_ routine: Routine, profile: String, agentName: String) -> String {
        switch RoutineDelivery(deliver: routine.deliver, profile: profile) {
        case .thisChat:
            String(localized: "Posted in this chat, and \(agentName) replies.")
        case .pastRunsOnly:
            String(localized: "Kept in past runs only.")
        case .inbox:
            String(localized: "Filed in the Inbox, under Routines.")
        case .elsewhere(let raw):
            String(localized: "Sent to \(RoutineDelivery.places(raw, profile: profile)).")
        }
    }

    /// Stop after, continuity and missed runs, where they differ from the plain routine.
    static func options(_ routine: Routine) -> String? {
        var parts: [String] = []
        if let times = routine.repeatTimes, !routine.isOneOff {
            let left = max(0, times - routine.repeatCompleted)
            parts.append(
                times == 1
                    ? String(localized: "Stops after 1 run.")
                    : String(localized: "Stops after \(times) runs; \(left) left."))
        }
        if routine.continuity { parts.append(String(localized: "Each run sees the last one's output.")) }
        switch routine.catchUp {
        case true?: parts.append(String(localized: "Missed runs run once when the gateway is back."))
        case false?: parts.append(String(localized: "Missed runs are skipped."))
        case nil: break
        }
        return parts.isEmpty ? nil : parts.joined(separator: " ")
    }

    /// The page's relative time: "in 7 hours", "tomorrow". Named and wide, so 2 h 40 min left
    /// rounds to "in 3 hours". `now` is the clock, so a test can pin it. The list row uses this too.
    static func relativeWords(_ date: Date, now: Date = .now) -> String {
        now.formatted(
            Date.AnchoredRelativeFormatStyle(anchor: date, presentation: .named, unitsStyle: .wide))
    }

    /// "Next run tomorrow at 8:00 AM", or why there's none.
    static func nextRun(_ routine: Routine, now: Date = .now) -> String? {
        if routine.isFinished { return String(localized: "It has finished and won't run again.") }
        if !routine.isOn { return String(localized: "Paused, so there's no next run.") }
        guard let next = routine.nextRun else { return nil }
        let relative = relativeWords(next, now: now)
        return String(localized: "Next run \(relative), \(next.formatted(date: .abbreviated, time: .shortened))")
    }

    /// How the run went, in a sentence.
    static func outcome(_ run: RoutineRun) -> String {
        switch run.status {
        case .running: return String(localized: "Running now.")
        case .finished:
            return run.isScriptOnly
                ? String(localized: "Its script ran.") : String(localized: "Finished.")
        case .incomplete: return String(localized: "Stopped before giving a final answer.")
        case .failed:
            return run.reason.map { String(localized: "Failed: \($0)") } ?? String(localized: "Failed.")
        case .didNotRun:
            return run.reason.map { String(localized: "Didn't run: \($0)") }
                ?? String(localized: "Didn't run. Hermes stopped it before it started.")
        case .cancelled:
            return run.reason.map { String(localized: "Stopped: \(Self.reason($0))") } ?? String(localized: "Stopped.")
        case .missed:
            return run.reason.map { String(localized: "Missed: \($0)") }
                ?? String(localized: "Missed while the gateway was off.")
        }
    }

    /// Hermes's reason for a stop, said plainly where it's one of its own.
    private static func reason(_ text: String) -> String {
        switch text {
        case "cancelled on request (Stop)": String(localized: "someone pressed Stop.")
        case "job removed while running": String(localized: "the routine was deleted while it ran.")
        default: text
        }
    }

    /// "Today at 8:00 AM · took 2 min, 14 sec".
    static func when(_ run: RoutineRun) -> String {
        let started = run.started.formatted(date: .abbreviated, time: .shortened)
        guard let duration = run.duration else { return started }
        return String(localized: "\(started) · took \(Self.duration(duration))")
    }

    static func duration(_ seconds: TimeInterval) -> String {
        let style = Duration.UnitsFormatStyle(
            allowedUnits: seconds < 60 ? [.seconds] : [.hours, .minutes, .seconds], width: .abbreviated,
            maximumUnitCount: 2)
        return Duration.seconds(max(1, seconds.rounded())).formatted(style)
    }

    /// A preview's inline markdown (bold, code) styled rather than shown as asterisks.
    static func inline(_ markdown: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(
            interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        return (try? AttributedString(markdown: markdown, options: options)) ?? AttributedString(markdown)
    }

    static func status(_ status: RoutineRun.Status) -> String {
        switch status {
        case .running: String(localized: "Running")
        case .finished: String(localized: "Finished")
        case .incomplete: String(localized: "Stopped early")
        case .failed: String(localized: "Failed")
        case .didNotRun: String(localized: "Didn't run")
        case .cancelled: String(localized: "Stopped")
        case .missed: String(localized: "Missed")
        }
    }

    static func symbol(_ status: RoutineRun.Status) -> String {
        switch status {
        case .running: "circle.dotted"
        case .finished: "checkmark.circle"
        case .incomplete: "exclamationmark.circle"
        case .failed: "xmark.octagon.fill"
        case .didNotRun: "exclamationmark.triangle.fill"
        case .cancelled: "stop.circle"
        case .missed: "clock.badge.xmark"
        }
    }

    static func wentWrong(_ status: RoutineRun.Status) -> Bool {
        status == .failed || status == .didNotRun
    }
}
