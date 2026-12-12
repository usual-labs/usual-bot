import Foundation
import Testing

@testable import HermesKit

@MainActor
@Suite("Copied links and chat windows")
struct ChatLinkTests {
    @Test func aCopiedLinkReadsBackWithIDsOnly() throws {
        let row = try #require(ChatLink(chat: "room:abc-123", message: .row(42), gateway: "0a1b2c3d4e5f").url)
        #expect(row.query == "gateway=0a1b2c3d4e5f&row=42")
        #expect(AppLink(row) == .copied(ChatLink(chat: "room:abc-123", message: .row(42), gateway: "0a1b2c3d4e5f")))
        let when = Date(timeIntervalSince1970: 1_780_000_000.25)
        let time = try #require(ChatLink(chat: "forge", message: .time(when), gateway: "aa").url)
        guard case .copied(let link) = AppLink(time), case .time(let read) = link.message else {
            Issue.record("Not read as a copied link: \(time)")
            return
        }
        #expect(abs(read.timeIntervalSince(when)) < 0.001)
        // A chat link from Copy Link names its gateway, and nothing else.
        let chat = try #require(ChatLink(chat: "forge", gateway: "aa").url)
        #expect(AppLink(chat) == .copied(ChatLink(chat: "forge", gateway: "aa")))
        // Without a gateway or a message it's the plain chat link it always was.
        #expect(AppLink(URL(string: "usualbot://chat/forge")!) == .chat("forge", text: nil))
        #expect(AppLink(URL(string: "usualbot://chat/forge?row=abc")!) == .chat("forge", text: nil))
    }

    @Test func aGatewaysTagSaysNothingOfItsAddress() throws {
        let gateway = try GatewayAddress(parsing: "https://hermes.example.com")
        #expect(gateway.linkTag.count == 12)
        #expect(!gateway.linkTag.contains("example"))
        #expect(gateway.linkTag == (try GatewayAddress(parsing: "https://HERMES.example.com/")).linkTag)
        #expect(gateway.linkTag != (try GatewayAddress(parsing: "http://100.101.102.103:9119")).linkTag)
    }

    @Test func aMessageIsFoundByItsRowOrNearestTime() {
        let now = Date(timeIntervalSince1970: 1_780_000_000)
        let items = [
            TranscriptItem(id: 0, content: .user("Status?"), rowID: 7, date: now),
            TranscriptItem(id: 1, content: .notice("Stopped"), date: now.addingTimeInterval(5)),
            TranscriptItem(id: 2, content: .assistant("All green."), date: now.addingTimeInterval(20)),
        ]
        #expect(MessageRef.row(7).itemID(in: items) == 0)
        #expect(MessageRef.row(8).itemID(in: items) == nil)
        // A notice isn't a message, so the nearest message takes it.
        #expect(MessageRef.time(now.addingTimeInterval(6)).itemID(in: items) == 0)
        #expect(MessageRef.time(now.addingTimeInterval(19)).itemID(in: items) == 2)
        #expect(MessageRef.time(now.addingTimeInterval(600)).itemID(in: items) == nil)
        // The link names a row when there is one, else the time; a notice gets none.
        #expect(MessageRef(items[0]) == .row(7))
        #expect(MessageRef(items[2]) == .time(now.addingTimeInterval(20)))
        #expect(MessageRef(items[1]) == nil)
    }

    @Test func aLinkToAnotherAddedGatewaySwitchesToIt() throws {
        let model = AppModel.demo()
        #expect(model.activeGateway?.id == "demo-work")
        let url = try #require(ChatLink(chat: "scout", message: .row(3), gateway: DemoHome.gateway.linkTag).url)
        model.open(url)
        #expect(model.activeGateway?.id == "demo-home")
        #expect(model.requestedContactID == "scout")
        #expect(model.requestedMessage?.message == .row(3))
        #expect(model.linkNotice == nil)
    }

    @Test func aLinkToAGatewayNotAddedSaysSo() throws {
        let model = AppModel.demo()
        let other = try GatewayAddress(parsing: "https://elsewhere.example.com").linkTag
        model.open(try #require(ChatLink(chat: "no-such-bot", gateway: other).url))
        #expect(model.linkNotice == "That link is for a gateway that isn't added on this device.")
        #expect(model.requestedContactID == nil)
        #expect(model.activeGateway?.id == "demo-work")
    }

    @Test func anUnknownTagOpensAChatTheGatewayInUseLists() throws {
        // The device that copied it reached the same gateway at another address.
        let model = AppModel.demo()
        let listed = try #require(model.contacts.first { $0.kind == .agent }).id
        let other = try GatewayAddress(parsing: "http://100.101.102.103:9119").linkTag
        model.open(try #require(ChatLink(chat: listed, message: .row(3), gateway: other).url))
        #expect(model.linkNotice == nil)
        #expect(model.requestedContactID == listed)
        #expect(model.requestedMessage?.message == .row(3))
        #expect(model.activeGateway?.id == "demo-work")
    }

    @Test func copyLinkNamesTheGatewayInUse() throws {
        let model = AppModel.demo()
        let contact = try #require(model.contacts.first { $0.kind == .agent })
        let url = try #require(model.link(to: contact.id))
        #expect(AppLink(url) == .copied(ChatLink(chat: contact.id, gateway: Demo.gateway.linkTag)))
        let notice = TranscriptItem(id: 99, content: .notice("Stopped"), date: .now)
        #expect(model.link(to: contact.id, message: notice) == nil)
    }

    @Test func aChatInItsOwnWindowCountsAsRead() {
        let model = AppModel.demo()
        model.windowShows("forge", window: "a")
        model.setWindowFocused(true, window: "a")
        #expect(model.isReading("forge"))
        // The main window letting go doesn't speak for the chat's window.
        model.setWindowFocused(false)
        #expect(model.isFocused)
        model.setWindowFocused(false, window: "a")
        #expect(!model.isReading("forge"))
        model.windowShows(nil, window: "a")
        #expect(model.windowChats.isEmpty)
    }
}
