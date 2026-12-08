import Foundation

#if os(iOS)
    import EventKit
    import EventKitUI
    import UIKit
#else
    import AppKit
#endif

/// Add to Calendar, for a date in a message. Nothing is saved without you: on iPhone it opens
/// Calendar's own new-event sheet, which since iOS 17 runs outside the app and needs no calendar
/// permission. macOS has no such sheet (EventKitUI is iPhone-only), and saving through EventKit
/// would ask for access and add the event unseen; the Mac opens the event in Calendar instead,
/// which asks which calendar it goes in.
@MainActor enum DetectedCalendar {
    static func add(_ item: DetectedItem) {
        guard let event = DetectedEvent(item) else { return }
        #if os(iOS)
            let new = EKEvent(eventStore: store)
            new.title = event.title
            new.startDate = event.start
            new.endDate = event.end
            new.isAllDay = event.allDay
            new.timeZone = event.timeZone
            let editor = EKEventEditViewController()
            editor.eventStore = store
            editor.event = new
            editor.editViewDelegate = closer
            present(editor)
        #else
            let file = FileManager.default.temporaryDirectory.appending(path: "Event \(UUID().uuidString).ics")
            do {
                try event.calendarFile(now: Date()).write(to: file, atomically: true, encoding: .utf8)
                NSWorkspace.shared.open(file)
            } catch {
                NSSound.beep()
            }
        #endif
    }

    #if os(iOS)
        private static let store = EKEventStore()
        private static let closer = EditorCloser()

        /// Over whatever is showing, once the item's menu has gone: presented while the menu
        /// still closes, the sheet would close with it.
        private static func present(_ controller: UIViewController) {
            Task { @MainActor in
                for _ in 0..<20 {
                    try? await Task.sleep(for: .milliseconds(50))
                    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                    guard let window = scenes.flatMap(\.windows).first(where: \.isKeyWindow),
                        var top = window.rootViewController
                    else { return }
                    while let next = top.presentedViewController { top = next }
                    if top.isBeingDismissed || top.isBeingPresented || top is UIAlertController { continue }
                    top.present(controller, animated: true)
                    return
                }
            }
        }

        /// EventKitUI's delegate isn't marked for the main actor, though it's called there.
        @MainActor private final class EditorCloser: NSObject, @preconcurrency EKEventEditViewDelegate {
            func eventEditViewController(
                _ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction
            ) {
                controller.dismiss(animated: true)
            }
        }
    #endif
}

/// The event a date in a message makes: the line it's on for a title, an hour long unless the
/// words gave a length, or the whole day when they named no time.
struct DetectedEvent: Equatable {
    let title: String
    let start: Date
    let end: Date
    let allDay: Bool
    let timeZone: TimeZone?

    init?(_ item: DetectedItem) {
        guard case .date(let date, let duration, let timeZone, let allDay) = item.kind else { return nil }
        title = item.line.isEmpty ? item.text : item.line
        self.allDay = allDay
        self.timeZone = timeZone
        if allDay {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = timeZone ?? .current
            start = calendar.startOfDay(for: date)
            let days = max(1, Int((duration / 86_400).rounded(.up)))
            end = calendar.date(byAdding: .day, value: days, to: start) ?? start
        } else {
            start = date
            end = date.addingTimeInterval(duration > 0 ? duration : 3600)
        }
    }

    /// An iCalendar file of the event, which Calendar opens to add it.
    func calendarFile(now: Date) -> String {
        var lines = [
            "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Usual Bot//EN", "BEGIN:VEVENT",
            "UID:\(UUID().uuidString)", "DTSTAMP:\(Self.stamp(now))",
        ]
        if allDay {
            lines += ["DTSTART;VALUE=DATE:\(day(start))", "DTEND;VALUE=DATE:\(day(end))"]
        } else {
            lines += ["DTSTART:\(Self.stamp(start))", "DTEND:\(Self.stamp(end))"]
        }
        lines += ["SUMMARY:\(Self.escaped(title))", "END:VEVENT", "END:VCALENDAR"]
        return lines.joined(separator: "\r\n") + "\r\n"
    }

    /// In UTC, which Calendar shows in your own time zone.
    private static func stamp(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
        return formatter.string(from: date)
    }

    private func day(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone ?? .current
        formatter.dateFormat = "yyyyMMdd"
        return formatter.string(from: date)
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: ";", with: "\\;")
            .replacingOccurrences(of: ",", with: "\\,").replacingOccurrences(of: "\n", with: "\\n")
    }
}
