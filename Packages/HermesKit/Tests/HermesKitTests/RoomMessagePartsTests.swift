import Foundation
import Testing

@testable import HermesKit

/// Members as `groups.state` lists them.
private let roster: [JSONValue] = [
    [
        "member_id": "m-writer", "profile": "writer", "handle": "writer",
        "target": ["kind": "local", "profile": "writer"],
    ],
    ["member_id": "m-scout", "profile": "scout", "handle": "scout", "display_name": "Scout"],
]

private func event(_ seq: Int, _ kind: String, actor: JSONValue, payload: JSONValue, id: String? = nil) -> RoomEvent {
    RoomEvent([
        "room_id": "r1", "seq": .number(Double(seq)), "event_id": .string(id ?? "e\(seq)"), "kind": .string(kind),
        "actor": actor, "payload": payload, "created_at": .number(1_792_735_000 + Double(seq)),
    ])!
}

private let user: JSONValue = ["kind": "user", "id": "u1"]
private func member(_ id: String) -> JSONValue { ["kind": "member", "id": .string(id)] }

private func reply(_ id: String, _ text: String, to discussion: String, round: Int = 0) -> JSONValue {
    [
        "member_id": .string(id), "text": .string(text), "discussion_event_id": .string(discussion),
        "round_index": .number(Double(round)),
    ]
}

struct RoomReplyQuoteTests {
    private func state() -> RoomState { RoomState(members: roster.compactMap(RoomMember.init)) }

    @Test func aReplyRightAfterItsMessageOrItsSiblingsHasNoQuote() {
        var room = state()
        room.apply([
            event(1, "message.user", actor: user, payload: ["text": "What's left?", "thread_id": "t"], id: "q"),
            event(2, "message.member", actor: member("m-writer"), payload: reply("m-writer", "The post.", to: "q")),
            event(3, "message.member", actor: member("m-scout"), payload: reply("m-scout", "Pricing.", to: "q")),
        ])
        #expect(room.items.allSatisfy { room.replyTo($0.id) == nil })
    }

    @Test func aReplyThatComesAfterTheTalkMovedOnQuotesWhatItAnswers() throws {
        var room = state()
        room.apply([
            event(1, "message.user", actor: user, payload: ["text": "What's left?", "thread_id": "t"], id: "q"),
            event(2, "message.user", actor: user, payload: ["text": "@scout and pricing?", "thread_id": "u"], id: "p"),
            event(3, "message.member", actor: member("m-writer"), payload: reply("m-writer", "The post.", to: "q")),
        ])
        let late = try #require(room.items.last)
        let quote = try #require(room.replyTo(late.id))
        #expect(quote.memberID == nil)
        #expect(quote.text == "What's left?")
        #expect(quote.itemID == room.items[0].id)
    }

    @Test func aLaterRoundAnswersTheReplyThatHandedItOn() throws {
        var room = state()
        room.apply([
            event(1, "message.user", actor: user, payload: ["text": "Plan the launch", "thread_id": "t"], id: "q"),
            event(
                2, "message.member", actor: member("m-writer"),
                payload: reply("m-writer", "Draft done. @scout check the numbers", to: "q"), id: "w"),
            event(3, "message.member", actor: member("m-scout"), payload: reply("m-scout", "On it.", to: "q")),
            event(
                4, "message.member", actor: member("m-scout"),
                payload: reply("m-scout", "Numbers check out.", to: "q", round: 1)),
        ])
        let last = try #require(room.items.last)
        let quote = try #require(room.replyTo(last.id))
        #expect(quote.memberID == "m-writer")
    }
}

struct RoomFileTests {
    @Test func filesAloneAreAMessage() throws {
        var room = RoomState(members: roster.compactMap(RoomMember.init))
        let manifest: JSONValue = [
            [
                "attachment_id": "att_0123456789abcdef0123456789abcdef", "kind": "image", "name": "hero.png",
                "size": 1200, "mime": "image/png",
            ]
        ]
        room.apply([
            event(1, "message.user", actor: user, payload: ["text": "", "thread_id": "t", "attachments": manifest])
        ])
        let item = try #require(room.items.first)
        #expect(item.content == .user(""))
        let file = try #require(room.files[item.id]?.first)
        #expect(file.eventID == "e1")
        #expect(file.kind == .image)
        #expect(file.manifest["size"] == 1200)
        #expect(RoomThread.readable("") == "Sent a file")
    }

    @Test func uploadsAreFiledAsTheGatewayChecksThem() {
        let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])
        let image = RoomUpload(name: "a.png", data: png)
        #expect(image.kind == .image && image.mime == "image/png")
        // Named an image, but isn't one: it goes as a plain file.
        let fake = RoomUpload(name: "b.png", data: Data("hello".utf8))
        #expect(fake.kind == .file && fake.mime == "application/octet-stream")
        #expect(RoomUpload(name: "c.pdf", data: Data("%PDF-1.7".utf8)).kind == .pdf)
        #expect(RoomUpload(name: "notes.md", data: Data("# Hi".utf8)).mime == "text/markdown")
        #expect(RoomUpload(name: "dir/x.txt", data: Data("x".utf8)).name == "dir-x.txt")
    }

    @Test func tooManyOrTooLargeFilesAreSaidBeforeSending() {
        let small = Attachment(name: "a.txt", data: Data("a".utf8))
        #expect(RoomThread.filesProblem([small]) == nil)
        #expect(RoomThread.filesProblem(Array(repeating: small, count: 9)) != nil)
        let large = Attachment(name: "big.bin", data: Data(count: 15_000_001))
        #expect(RoomThread.filesProblem([large]) != nil)
    }
}

@MainActor
struct RoomMemberChangeTests {
    @Test func aChangeOfMembersSaysWhoJoinedAndLeftAndKeepsOldNames() {
        var room = RoomState(members: roster.compactMap(RoomMember.init))
        room.apply([
            event(1, "message.member", actor: member("m-scout"), payload: ["member_id": "m-scout", "text": "Hi"]),
            event(
                2, "room.members_changed", actor: ["kind": "system", "id": "room-control"],
                payload: [
                    "previous_members": .array(roster),
                    "members": [roster[0], ["member_id": "ops", "profile": "ops", "handle": "ops"]],
                ]),
        ])
        #expect(room.items.map(\.content).contains(.notice("Ops joined the room")))
        #expect(room.items.map(\.content).contains(.notice("Scout left the room")))
        #expect(room.member("m-scout") == nil)
        #expect(room.name("m-scout") == "Scout")
        #expect(room.formerMember(profile: "scout")?.id == "m-scout")
    }

    @Test func theRosterSentKeepsMembersAsListedAndSeatsANewBot() {
        let summary = RoomSummary(["room_id": "r1", "name": "Room", "members": .array(roster)])!
        let room = RoomThread(summary: summary, channel: { nil })
        room.rosterRows =
            roster + [
                [
                    "member_id": "peer", "profile": "far", "handle": "far", "joined_at": 1,
                    "target": [
                        "kind": "peer", "peer_id": "p", "installation_id": "i", "profile": "far",
                        "capability_digest": "d",
                    ],
                ]
            ]
        let rows = room.roster(for: ["writer", "ops"])
        #expect(rows.compactMap { $0["member_id"]?.stringValue } == ["m-writer", "peer", "ops"])
        // Only the fields the gateway takes back.
        #expect(rows[1]["joined_at"] == nil)
        #expect(rows[2]["target"]?["kind"] == "local")
    }

    @Test func aMemberWhoseBotWasntOfferedStays() {
        let summary = RoomSummary(["room_id": "r1", "name": "Room", "members": .array(roster)])!
        let room = RoomThread(summary: summary, channel: { nil })
        room.rosterRows = roster
        // Scout's Bot isn't on this device, so the sheet didn't list it: only Writer could leave.
        let rows = room.roster(for: ["ops"], offered: ["writer", "ops"])
        #expect(rows.compactMap { $0["member_id"]?.stringValue } == ["m-scout", "ops"])
    }
}
