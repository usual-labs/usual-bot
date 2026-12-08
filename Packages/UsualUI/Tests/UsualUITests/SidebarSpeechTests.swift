import Foundation
import HermesKit
import Testing

@testable import UsualUI

struct SidebarSpeechTests {
    private let forge = Contact(id: "forge", name: "Forge", unreadCount: 2, activity: .needsYou)
    private let atlas = Contact(id: "atlas", name: "Atlas", unreadCount: 3)
    private let ops = Contact(id: "ops", name: "Ops", activity: .working)

    @Test func aRowSaysWhetherItNeedsYouOrIsWorkingAndWhatsUnread() {
        #expect(
            SidebarSpeech.row(forge, preview: "Needs your OK", stamp: nil)
                == "Forge, needs you, 2 unread, Needs your OK")
        #expect(SidebarSpeech.row(ops, preview: "Checking", stamp: "10:44 AM") == "Ops, working, Checking, 10:44 AM")
        #expect(SidebarSpeech.row(Contact(id: "a", name: "Scribe"), preview: "", stamp: nil) == "Scribe")
    }

    @Test func aPinnedChatSaysSo() {
        let pinned = Contact(id: "atlas", name: "Atlas", unreadCount: 3, isPinned: true)
        #expect(SidebarSpeech.row(pinned, preview: "", stamp: nil) == "Atlas, pinned, 3 unread")
    }

    @Test func aChatMarkedUnreadSaysUnreadWithoutACount() {
        var marked = Contact(id: "scribe", name: "Scribe")
        marked.isMarkedUnread = true
        #expect(SidebarSpeech.row(marked, preview: "Done", stamp: nil) == "Scribe, unread, Done")
        #expect(
            SidebarSpeech.section(SidebarBlock(section: nil, contacts: [marked, ops]), isFolded: true)
                == "Folded, 2 chats, unread")
        // A count says more.
        marked.unreadCount = 1
        #expect(SidebarSpeech.row(marked, preview: "", stamp: nil) == "Scribe, 1 unread")
    }

    @Test func aFoldedSectionSaysWhatItsHiddenRowsWould() {
        let block = SidebarBlock(section: nil, contacts: [forge, atlas, ops])
        #expect(SidebarSpeech.section(block, isFolded: true) == "Folded, 3 chats, needs you, 5 unread")
        #expect(SidebarSpeech.section(SidebarBlock(section: nil, contacts: [ops]), isFolded: true) == "Folded, 1 chat")
        #expect(SidebarSpeech.section(SidebarBlock(section: nil, contacts: []), isFolded: true) == "Folded")
        #expect(SidebarSpeech.section(block, isFolded: false) == "Open")
    }
}

struct SidebarRoleAndSnoozeSpeechTests {
    @Test func aBotsRoleFollowsItsName() {
        let ledger = Contact(
            id: "ledger", name: "Ledger",
            details: AgentDetails(profile: "ledger", description: "Keeps the books: invoices and receipts."))
        #expect(SidebarSpeech.row(ledger, preview: "Done", stamp: nil) == "Ledger, Keeps the books, Done")
    }

    @Test func aSnoozedLineSaysUntilWhen() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_000_000)  // a Friday
        let later = now.addingTimeInterval(3600)
        #expect(SnoozeWording.until(later, now: now, calendar: calendar).hasPrefix("until "))
        #expect(!SnoozeWording.until(later, now: now, calendar: calendar).contains("tomorrow"))
        let tomorrow = now.addingTimeInterval(24 * 3600)
        #expect(SnoozeWording.until(tomorrow, now: now, calendar: calendar).hasPrefix("until tomorrow, "))
    }
}

struct UnreadJumpTests {
    private func chat(_ id: String, unread: Int = 0) -> Contact {
        Contact(id: id, name: id, unreadCount: unread)
    }

    @Test func itPointsAtTheNearestUnreadChatBelowFirst() {
        let rows = [chat("a", unread: 1), chat("b"), chat("c"), chat("d", unread: 2), chat("e", unread: 1)]
        let jump = UnreadJump.find(rows: rows, visible: ["b", "c"])
        #expect(jump == UnreadJump(count: 3, target: "d", isBelow: true))
    }

    @Test func withNothingBelowItPointsUp() {
        let rows = [chat("a", unread: 1), chat("b", unread: 1), chat("c"), chat("d")]
        #expect(UnreadJump.find(rows: rows, visible: ["c", "d"]) == UnreadJump(count: 2, target: "b", isBelow: false))
    }

    @Test func itHidesWhenEveryUnreadChatIsInSightOrNothingWasMeasured() {
        let rows = [chat("a", unread: 1), chat("b")]
        #expect(UnreadJump.find(rows: rows, visible: ["a", "b"]) == nil)
        #expect(UnreadJump.find(rows: rows, visible: []) == nil)
    }

    @Test func theFilterKeepsUnreadWaitingAndOpenChats() {
        var waiting = chat("w")
        waiting.activity = .needsYou
        #expect(UnreadFilter.shows(chat("u", unread: 1), selection: nil))
        #expect(UnreadFilter.shows(waiting, selection: nil))
        #expect(UnreadFilter.shows(chat("open"), selection: "open"))
        #expect(!UnreadFilter.shows(chat("quiet"), selection: "open"))
    }
}

struct MachineRowTests {
    @Test func theMachineRowSaysWhenTheBotIsWaitingOnYou() {
        #expect(Contact.Activity.needsYou.label == "Needs you")
        #expect(Contact.Activity.working.label == "Working")
        #expect(Contact.Activity.idle.label == "Idle")
    }
}
