import Foundation
import HermesKit
import Testing

@testable import UsualUI

/// What a post on X's card says, and the avatars drawn for the widgets and the Live Activity.
@MainActor
struct XPostCardTests {
    private let now = Date(timeIntervalSince1970: 1_797_346_931)
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = Locale(identifier: "en_US")
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    @Test func anXPostIsAPageLikeAnyOther() {
        // So it counts towards the three cards, and only shows with link previews on.
        let found = LinkPreviewRow.found(in: "See https://x.com/someone/status/1868000000000000001 and more.")
        #expect(found.pages.map(\.absoluteString) == ["https://x.com/someone/status/1868000000000000001"])
        #expect(found.pages.first.flatMap(XPost.id(in:)) == "1868000000000000001")
    }

    @Test func saysHowOldAPostIsAsXDoes() {
        let twoHours = XPostCard.age(of: now.addingTimeInterval(-2 * 60 * 60), now: now, calendar: calendar)
        #expect(twoHours.contains("2"))
        let thisYear = XPostCard.age(of: now.addingTimeInterval(-12 * 24 * 60 * 60), now: now, calendar: calendar)
        #expect(thisYear == "Dec 3")
        let older = XPostCard.age(of: Date(timeIntervalSince1970: 1_142_974_214), now: now, calendar: calendar)
        #expect(older == "Mar 21, 2006")
    }

    @Test func readsTheWholePostToVoiceOver() {
        let post = XPost(
            id: "1", author: .init(name: "Sample Person", handle: "sampleperson"), text: "Hello there",
            replies: 3, likes: 12,
            media: [.init(url: URL(string: "https://pbs.twimg.com/media/a.jpg")!, width: 10, height: 10)])
        let spoken = XPostCard.spoken(post, now: now)
        #expect(spoken.hasPrefix("Post on X by Sample Person, @sampleperson"))
        #expect(spoken.contains("Hello there"))
        #expect(spoken.contains("Picture"))
        #expect(spoken.contains("3 replies"))
        #expect(spoken.contains("12 likes"))
        #expect(XPostCard.byline(post, now: now) == "@sampleperson")
    }

    @Test func theDemoPostShowsWithoutAskingX() {
        #expect(DemoXPosts.post("1868000000000000001")?.author.handle == "junopark_demo")
        #expect(DemoXPosts.post("2") == nil)
    }

    @Test func drawsABotsAvatarForTheWidgets() throws {
        let bot = Contact(id: "forge", name: "Forge")
        let pictures = BotPictures(pictures: [:])
        let light = try #require(AvatarSnapshot.png(of: bot, pictures: pictures, dark: false))
        let dark = try #require(AvatarSnapshot.png(of: bot, pictures: pictures, dark: true))
        // A PNG 44 points wide at 3×.
        #expect(light.prefix(4) == Data([0x89, 0x50, 0x4E, 0x47]))
        let width = light[16..<20].reduce(0) { $0 << 8 | Int($1) }
        #expect(width == 132)
        // The circle behind the character follows the appearance.
        #expect(light != dark)
        // The same look draws the same picture; a new colour is a new look.
        var recoloured = bot
        recoloured.tint = "#FF0000"
        #expect(AvatarSnapshot.look(of: bot, pictures: pictures) == AvatarSnapshot.look(of: bot, pictures: pictures))
        #expect(
            AvatarSnapshot.look(of: bot, pictures: pictures) != AvatarSnapshot.look(of: recoloured, pictures: pictures))
    }
}
