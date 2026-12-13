import HermesKit
import SwiftUI

/// Snooze and Bring Back, for chats and rooms. Snoozes stay on this device (`ChatSnoozes`).
///
/// Any two are equal, as with `ReadMarking`: its closures are new on every update of the window,
/// and they act on the app's one model.
struct ChatSnoozing: Equatable {
    let snooze: (Contact, ChatSnoozes.Length) -> Void
    let wake: (Contact) -> Void

    static func == (lhs: Self, rhs: Self) -> Bool { true }
}

extension ChatSnoozing {
    @MainActor init(_ model: AppModel) {
        self.init(
            snooze: { model.snoozes.snooze($0.id, for: $1) },
            wake: { model.snoozes.wake($0.id) })
    }

    /// Snooze's choices, or Bring Back for a snoozed chat. A pinned chat is kept in view on purpose,
    /// so it has neither.
    @MainActor @ViewBuilder func menuItems(for contact: Contact) -> some View {
        if contact.snoozedUntil != nil {
            Button("Bring Back Now", systemImage: "sunrise") { wakeAnnounced(contact) }
        } else if !contact.isPinned {
            Menu("Snooze", systemImage: "moon.zzz") {
                ForEach(ChatSnoozes.Length.allCases, id: \.self) { length in
                    Button(SnoozeWording.choice(length)) { snoozeAnnounced(contact, length) }
                }
                Divider()
                Text("Snoozes stay on this device")
            }
        }
    }

    @MainActor func snoozeAnnounced(_ contact: Contact, _ length: ChatSnoozes.Length) {
        snooze(contact, length)
        let until = ChatSnoozes.end(of: length, from: .now)
        AccessibilityNotification.Announcement(
            String(localized: "\(contact.name) snoozed \(SnoozeWording.until(until))")
        ).post()
    }

    @MainActor func wakeAnnounced(_ contact: Contact) {
        wake(contact)
        AccessibilityNotification.Announcement(String(localized: "\(contact.name) is back")).post()
    }
}

extension EnvironmentValues {
    /// `nil` where chats can't be snoozed.
    @Entry var chatSnoozing: ChatSnoozing?
}

/// How a snooze is put in words.
enum SnoozeWording {
    static func choice(_ length: ChatSnoozes.Length) -> String {
        switch length {
        case .hour: String(localized: "For an Hour")
        case .tomorrow: String(localized: "Until Tomorrow")
        case .nextWeek: String(localized: "Until Next Week")
        }
    }

    /// "until 3:40 PM", "until tomorrow, 9:00 AM", "until Monday, 9:00 AM", or a date further off.
    static func until(_ date: Date, now: Date = .now, calendar: Calendar = .current) -> String {
        let time = date.formatted(date: .omitted, time: .shortened)
        if calendar.isDate(date, inSameDayAs: now) {
            return String(localized: "until \(time)")
        }
        if let tomorrow = calendar.date(byAdding: .day, value: 1, to: now),
            calendar.isDate(date, inSameDayAs: tomorrow)
        {
            return String(localized: "until tomorrow, \(time)")
        }
        let days = calendar.dateComponents(
            [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)
        ).day
        if let days, days < 7 {
            return String(localized: "until \(date.formatted(.dateTime.weekday(.wide))), \(time)")
        }
        return String(localized: "until \(date.formatted(.dateTime.day().month(.abbreviated))), \(time)")
    }

    /// A snoozed row's line in place of its preview: "Snoozed until tomorrow, 9:00 AM".
    static func line(_ date: Date, now: Date = .now) -> String {
        String(localized: "Snoozed \(until(date, now: now))")
    }
}

extension View {
    /// Asks how long to snooze `contact` for, where a menu can't: an iPhone swipe action.
    func snoozeDialog(_ contact: Binding<Contact?>, snoozing: ChatSnoozing?) -> some View {
        confirmationDialog(
            "Snooze “\(contact.wrappedValue?.name ?? "")”",
            isPresented: Binding(get: { contact.wrappedValue != nil }, set: { if !$0 { contact.wrappedValue = nil } }),
            titleVisibility: .visible, presenting: contact.wrappedValue
        ) { chat in
            if let snoozing {
                ForEach(ChatSnoozes.Length.allCases, id: \.self) { length in
                    Button(SnoozeWording.choice(length)) { snoozing.snoozeAnnounced(chat, length) }
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text(
                "It comes back at the top when the time is up, or sooner if it needs you. Snoozes stay on this device."
            )
        }
    }
}
