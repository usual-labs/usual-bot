import Foundation
import Testing

@testable import HermesKit

struct BotRoleTests {
    @Test func aShortDescriptionIsTheRoleWhole() {
        #expect(BotRole.short("Writes release notes.") == "Writes release notes")
        #expect(BotRole.short("  Keeps the books  ") == "Keeps the books")
    }

    @Test func aLongDescriptionGivesItsFirstPhraseWhenThatIsShort() {
        #expect(BotRole.short("Keeps the books: invoices, receipts and the monthly close.") == "Keeps the books")
        #expect(BotRole.short("Watches servers, backups and costs, and reports each morning.") == "Watches servers")
        #expect(BotRole.short("Drafts posts — release notes and emails in the house style.") == "Drafts posts")
    }

    @Test func oneLongSentenceGivesNone() {
        #expect(BotRole.short("Writes and ships code across the web app and the API; opens pull requests.") == nil)
        #expect(BotRole.short("Teaches Dutch in short daily lessons, with a review every week.") == nil)
        #expect(BotRole.short("") == nil)
        #expect(BotRole.short(nil) == nil)
    }

    @Test func onlyTheFirstLineCounts() {
        #expect(BotRole.short("Research\nLong notes on how it works.") == "Research")
    }

    @Test func roomsHaveNoRole() {
        let room = Contact(id: "r", name: "Launch", kind: .room(memberIDs: []))
        #expect(room.role == nil)
        let bot = Contact(id: "b", name: "Ledger", details: AgentDetails(profile: "b", description: "Bookkeeper"))
        #expect(bot.role == "Bookkeeper")
    }

    @Test func aBotWhosePreviewIsItsDescriptionShowsNoRole() {
        var bot = Contact(id: "b", name: "Ledger", details: AgentDetails(profile: "b", description: "Bookkeeper"))
        bot.preview = "Bookkeeper"
        #expect(bot.role == nil)
        bot.preview = "October invoices are drafted"
        #expect(bot.role == "Bookkeeper")
    }
}

@MainActor
struct ChatSnoozesTests {
    private let defaults = UserDefaults(suiteName: "ChatSnoozesTests-\(UUID().uuidString)")!
    private let gateway = try! GatewayAddress(parsing: "https://hermes.example.com")

    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    /// Friday 15 January 2027, 08:00 UTC.
    private let friday = Date(timeIntervalSince1970: 1_800_000_000)

    @Test func lengthsEndInAnHourTomorrowMorningAndNextMonday() {
        #expect(ChatSnoozes.end(of: .hour, from: friday, calendar: utc) == friday.addingTimeInterval(3600))
        let tomorrow = ChatSnoozes.end(of: .tomorrow, from: friday, calendar: utc)
        #expect(utc.component(.day, from: tomorrow) == 16)
        #expect(utc.component(.hour, from: tomorrow) == 9)
        let nextWeek = ChatSnoozes.end(of: .nextWeek, from: friday, calendar: utc)
        #expect(utc.component(.day, from: nextWeek) == 18)
        #expect(utc.component(.hour, from: nextWeek) == 9)
        #expect(utc.component(.weekday, from: nextWeek) == 2)
        // From a Monday, next week is the Monday after.
        let monday = friday.addingTimeInterval(3 * 24 * 3600)
        let after = ChatSnoozes.end(of: .nextWeek, from: monday, calendar: utc)
        #expect(utc.component(.day, from: after) == 25)
    }

    @Test func aChatComesBackAtTheTopWhenItsTimeIsUp() {
        let snoozes = ChatSnoozes(defaults: defaults)
        var clock = friday
        snoozes.now = { clock }
        snoozes.load(for: gateway)
        snoozes.snooze("tutor", for: .hour)
        #expect(snoozes.snoozedUntil("tutor") == friday.addingTimeInterval(3600))

        clock = friday.addingTimeInterval(3601)
        snoozes.expire()
        #expect(snoozes.snoozedUntil("tutor") == nil)
        #expect(snoozes.returned["tutor"] == clock)
        snoozes.unload()
    }

    @Test func wakingBringsItBackNowAndSnoozesStayOnTheDevice() {
        let snoozes = ChatSnoozes(defaults: defaults)
        snoozes.now = { friday }
        snoozes.load(for: gateway)
        snoozes.snooze("tutor", for: .tomorrow)
        snoozes.snooze("ledger", for: .nextWeek)
        snoozes.wake("ledger")
        #expect(snoozes.returned["ledger"] == friday)

        let again = ChatSnoozes(defaults: defaults)
        again.now = { friday }
        again.load(for: gateway)
        #expect(again.snoozedUntil("tutor") != nil)
        #expect(again.snoozedUntil("ledger") == nil)
        again.clear()
        snoozes.unload()
    }

    @Test func aChatThatCameBackSortsAboveNewerOnes() {
        var tutor = Contact(id: "tutor", name: "Tutor", lastActive: friday.addingTimeInterval(-86_400))
        let ops = Contact(id: "ops", name: "Ops", lastActive: friday.addingTimeInterval(-60))
        tutor.returnedAt = friday
        #expect(Contact.rosterOrder(tutor, ops))
    }

    @Test func snoozedChatsAreInNoBlock() {
        var tutor = Contact(id: "tutor", name: "Tutor")
        tutor.snoozedUntil = friday
        let ops = Contact(id: "ops", name: "Ops")
        let blocks = SidebarBlock.blocks(for: [tutor, ops], in: [])
        #expect(blocks.flatMap(\.contacts).map(\.id) == ["ops"])
    }
}
