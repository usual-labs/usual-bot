import HermesKit
import SwiftUI

/// The line under a chat's name (`NamePill`): the link's state, that the Bot is paused, or, in the
/// Simple view, that it works in the background. One line fits, so the first that applies shows.
/// The Simple view had a bar above the message box for the background work, which took room for
/// something you can rarely act on; Stop is on the Bot's profile (`RunningSection`), which the
/// name opens. The Advanced view keeps its bar, so its name says nothing more.
enum NameLine: Equatable {
    case link(LinkNote)
    case paused
    /// Commands the Bot left running, the oldest since `since`.
    case working(since: Date)

    static func choose(link: LinkNote?, paused: Bool, workingSince: Date?, advanced: Bool) -> NameLine? {
        if let link { return .link(link) }
        if paused { return .paused }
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

    /// Mac chat: the line under the name. A link note wins; a room shows only that note.
    enum MacStatus: Equatable {
        case online
        case working
        case paused
        case link(LinkNote)
        case none
    }

    static func macStatus(link: LinkNote?, paused: Bool, replying: Bool, isRoom: Bool) -> MacStatus {
        if let link { return .link(link) }
        if isRoom { return .none }
        if paused { return .paused }
        if replying { return .working }
        return .online
    }

    /// The words of a Mac status line. Working's green dot is drawn beside "Working", not in the string.
    static func macStatusWords(_ status: MacStatus) -> String? {
        switch status {
        case .online: String(localized: "Online")
        case .working: String(localized: "Working")
        case .paused: String(localized: "Paused")
        case .link(let note): note.text
        case .none: nil
        }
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
