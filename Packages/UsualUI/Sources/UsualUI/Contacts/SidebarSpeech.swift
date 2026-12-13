import Foundation
import HermesKit

/// What VoiceOver says for the sidebar. A row's dot, count and moving avatar are each one fact,
/// so they're spoken as words rather than left to whichever child views SwiftUI combines.
enum SidebarSpeech {
    /// "Forge, Writes code, pinned, needs you, 2 unread, Needs your OK…, 10:44 AM". A snoozed chat's
    /// preview says until when.
    static func row(_ contact: Contact, preview: String, stamp: String?) -> String {
        let pinned = contact.isPinned ? [String(localized: "pinned")] : []
        let facts = facts(
            activity: contact.activity, unreadCount: contact.unreadCount, marked: contact.isMarkedUnread)
        return ([contact.name, contact.role ?? ""] + pinned + facts + [preview, stamp ?? ""])
            .filter { !$0.isEmpty }
            .joined(separator: ", ")
    }

    /// A heading's value. Folded, it says how many chats it holds and what its hidden rows would,
    /// as its heading shows it.
    static func section(_ block: SidebarBlock, isFolded: Bool) -> String {
        folded(
            chats: block.contacts.count, isFolded: isFolded, needsYou: block.needsYou,
            unreadCount: block.unreadCount, marked: block.hasMarkedUnread)
    }

    /// "Folded, 3 chats, needs you, 2 unread", for a section or the Snoozed list.
    static func folded(chats: Int, isFolded: Bool, needsYou: Bool, unreadCount: Int, marked: Bool) -> String {
        guard isFolded else { return String(localized: "Open") }
        let count = chats > 0 ? [chatCount(chats)] : []
        let facts = facts(activity: needsYou ? .needsYou : .idle, unreadCount: unreadCount, marked: marked)
        return ([String(localized: "Folded")] + count + facts).joined(separator: ", ")
    }

    private static func facts(activity: Contact.Activity, unreadCount: Int, marked: Bool) -> [String] {
        var facts: [String] = []
        switch activity {
        case .needsYou: facts.append(String(localized: "needs you"))
        case .working: facts.append(String(localized: "working"))
        case .idle: break
        }
        if unreadCount > 0 {
            facts.append(String(localized: "\(unreadCount) unread"))
        } else if marked {
            facts.append(String(localized: "unread"))
        }
        return facts
    }

    /// "1 chat", "3 chats".
    static func chatCount(_ count: Int) -> String {
        String(AttributedString(localized: "^[\(count) chat](inflect: true)").characters)
    }
}
