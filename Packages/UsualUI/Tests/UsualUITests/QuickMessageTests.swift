import Testing

@testable import HermesKit
@testable import UsualUI

@MainActor
struct QuickMessageTests {
    @Test func tabCyclesRecipientsAndWraps() {
        let ids = ["hermes", "scout", "room:r1"]
        #expect(QuickMessageView.cycle(ids, from: "hermes", by: 1) == "scout")
        #expect(QuickMessageView.cycle(ids, from: "room:r1", by: 1) == "hermes")
        #expect(QuickMessageView.cycle(ids, from: "hermes", by: -1) == "room:r1")
        // Someone no longer listed: start from the first.
        #expect(QuickMessageView.cycle(ids, from: "gone", by: 1) == "scout")
        #expect(QuickMessageView.cycle([], from: nil, by: 1) == nil)
    }

    @Test func secretsAndSudoPasswordsGetTheirOwnTitles() {
        let secret = SecretPrompt(id: "1", sessionID: "s", kind: .secret(name: "KEY", message: "**Key?**"))
        #expect(SecretCard.title(secret, agentName: "Ops") == "Ops needs a secret")
        let sudo = SecretPrompt(id: "2", sessionID: "s", kind: .sudo(command: "sudo ls"))
        #expect(SecretCard.title(sudo, agentName: "Ops") == "Ops needs your sudo password")
    }

    @Test func waitingOnYouListsRoomRetriesAndAppConnections() throws {
        let model = AppModel.demo()
        // The demo room is idle, so give one a stopped reply of its own.
        let contact = try #require(model.sidebarContacts.first { $0.name == "Launch crew" })
        let summary = try #require(
            RoomSummary(["room_id": "launch", "name": "Launch crew", "members": .array([])]))
        let room = RoomThread.sample(summary, events: [], retries: ["demo-retry": nil])
        let retry = WaitingOnYou.rows(in: room, contact: contact, advanced: false).first { $0.id == "demo-retry" }
        #expect(retry?.title == "A reply in Launch crew didn't finish")
        if case .retry = retry?.action {} else { Issue.record("A stopped room reply should offer Try Again") }
        let rows = WaitingOnYou.rows(model: model, contacts: model.sidebarContacts)
        let connect = rows.first { $0.id == "demo-connect" }
        #expect(connect?.title == "Scribe wants to connect Notion and Google Drive")
        if case .open = connect?.action {} else { Issue.record("A connection request should open its chat") }
    }

    @Test func waitingRowsSayWhatEachRequestIsAndWhoAsks() {
        let model = AppModel.demo()
        let rows = WaitingOnYou.rows(model: model, contacts: model.sidebarContacts)
        #expect(rows.first { $0.id == "demo-folder" }?.title == "Forge wants to read and change a folder")
        #expect(rows.first { $0.id == "demo-approval" }?.title == "Forge wants to run a command")
        // A room's request shows the Bot asking, not the room.
        let room = rows.first { $0.title == "Forge in Launch crew wants to run a command" }
        #expect(room?.contact.name == "Launch crew")
        #expect(room?.avatar?.id == "forge")
    }

    @Test func aQuickMessageWaitsForItsChatOrSaysWhyItCant() {
        #expect(QuickSend.readiness(canSend: true, link: .online(.legacy), failure: nil) == .ready)
        #expect(QuickSend.readiness(canSend: false, link: .online(.legacy), failure: nil) == .opening)
        #expect(QuickSend.readiness(canSend: false, link: .connecting, failure: nil) == .opening)
        #expect(
            QuickSend.readiness(canSend: false, link: .offline("No route to host"), failure: nil)
                == .blocked("You're offline, so this didn't send. Send it again once Usual Bot reconnects."))
        // A Bot's chat keeps it to send once reconnected; a room doesn't.
        #expect(
            QuickSend.readiness(canSend: false, link: .offline("No route to host"), failure: nil, canHold: true)
                == .holds)
        #expect(
            QuickSend.readiness(canSend: false, link: .online(.legacy), failure: "Chat isn't supported yet.")
                == .blocked("Chat isn't supported yet."))
        #expect(
            QuickSend.readiness(canSend: false, link: .online(.legacy), failure: nil, roomServiceStopped: true)
                == .blocked("The gateway's room service isn't running, so Bots won't answer."))
    }
}
