import HermesKit
import SwiftUI

#if os(iOS)
    /// An iPhone row's swipe actions, the same choices as its menu: Read or Unread from the leading
    /// edge, and Hide, Snooze (or Bring Back) and Pin from the trailing one. Hide asks nothing, as in
    /// the menu, and Settings › General lists the Bot to show again; it never takes a full swipe.
    struct SidebarSwipes: ViewModifier {
        let contact: Contact
        let canPin: Bool
        let setPinned: (Bool) -> Void
        /// Asks how long for (`snoozeDialog`).
        let snooze: () -> Void
        /// `nil` where the Bot can't be hidden.
        let hide: (() -> Void)?
        @Environment(\.readMarking) private var readMarking
        @Environment(\.chatSnoozing) private var chatSnoozing

        func body(content: Content) -> some View {
            content
                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                    if let readMarking {
                        if contact.hasUnread {
                            Button("Read", systemImage: "envelope.open") { readMarking.markRead(contact) }
                                .tint(.blue)
                        } else if contact.kind == .agent {
                            Button("Unread", systemImage: "envelope.badge") {
                                readMarking.markUnread(contact, nil)
                                AccessibilityNotification.Announcement(String(localized: "Marked as unread")).post()
                            }
                            .tint(.blue)
                        }
                    }
                }
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    if let hide {
                        Button("Hide", systemImage: "eye.slash", action: hide)
                            .tint(.gray)
                    }
                    if let chatSnoozing {
                        if contact.snoozedUntil != nil {
                            Button("Bring Back", systemImage: "sunrise") { chatSnoozing.wakeAnnounced(contact) }
                                .tint(.indigo)
                        } else if !contact.isPinned {
                            Button("Snooze", systemImage: "moon.zzz", action: snooze)
                                .tint(.indigo)
                        }
                    }
                    if canPin, contact.snoozedUntil == nil {
                        if contact.isPinned {
                            Button("Unpin", systemImage: "pin.slash") { setPinned(false) }
                                .tint(.orange)
                        } else {
                            Button("Pin", systemImage: "pin") { setPinned(true) }
                                .tint(.orange)
                        }
                    }
                }
        }
    }
#endif
